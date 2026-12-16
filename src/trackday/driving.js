import { LENGTH, locate, sample, surfaceAt, wrap } from '../circuit/track.js'

// Game estimates, with forces divided by mass. Launch and grip in m/s²,
// wheel power in kW/tonne, drag times speed squared in m/s². Ratios give
// road speed in m/s at 6200 rpm. Equal mode also shares the contact body.
const five = [13.5, 23, 34, 45, 57]
const tunes = {
  i20: { launch: 3.3, power: 49, drag: 0.00038, grip: 8.9, lock: 0.2, gears: five },
  vitara: { launch: 3.5, power: 54, drag: 0.00045, grip: 8.1, lock: 0.17, gears: [14, 23, 32, 40, 48, 58] },
  xcent: { launch: 3.1, power: 45, drag: 0.00039, grip: 8.5, lock: 0.19, gears: five },
  venue: {
    launch: 4.1,
    power: 67,
    drag: 0.00043,
    grip: 8.6,
    lock: 0.18,
    gears: [11, 18, 26, 34, 42, 50, 59],
    shiftTicks: 5,
  },
}
const surfaces = {
  // Grip factor and extra rolling resistance proportional to speed squared.
  asphalt: [1, 0],
  kerb: [0.92, 0.0005],
  paint: [0.8, 0.002],
  grass: [0.56, 0.012],
  gravel: [0.42, 0.03],
}
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const pedal = (x) => (Number.isFinite(x) ? clamp(x, 0, 1) : 0)
const angle = (x) => Math.atan2(Math.sin(x), Math.cos(x))
const idle = 850

export function park(c) {
  c.v = c.steer = c.throttle = c.brake = c.shift = 0
  c.gear = 1
  c.rpm = idle
}

export function automatic(c, stock) {
  const { gears, shiftTicks = 10 } = stock ? tunes[c.carId] : tunes.i20
  const was = c.gear
  while (c.gear < gears.length && c.v >= gears[c.gear - 1]) c.gear++
  while (c.gear > 1 && c.v < 0.72 * gears[c.gear - 2]) c.gear--
  if (c.gear > was) c.shift = shiftTicks
  else if (c.shift) c.shift--
  const engaged = (6200 * c.v) / gears[c.gear - 1]
  c.rpm = Math.round(Math.min(6600, Math.max(idle + 1200 * c.throttle, engaged)))
}

export function drive(c, input, stock, dt) {
  const tune = stock ? tunes[c.carId] : tunes.i20
  const target = Number.isFinite(input?.steer) ? clamp(input.steer, -1, 1) : 0
  const unwind = target * c.steer < 0 || Math.abs(target) < Math.abs(c.steer)
  const change = dt * (unwind ? 8 : 3.5)
  c.steer += clamp(target - c.steer, -change, change)
  c.throttle = pedal(input?.gas)
  c.brake = pedal(input?.brake)

  const p = sample(c.s)
  const [traction, drag] = surfaces[surfaceAt(p, c.d)]
  const grip = tune.grip * traction
  const speed2 = c.v * c.v
  const power = Math.min(tune.launch, tune.power / Math.max(1, c.v))
  const pull = c.throttle * power * (c.shift ? 0.2 : 1)
  // Reserve some tyre force for steering under full braking. At speed the
  // rack asks for a fraction of available lateral grip, with no downforce.
  const longitudinal = Math.min(pull, grip * 0.75) - grip * 0.92 * c.brake
  const lateral = Math.sqrt(grip * grip - longitudinal * longitudinal)
  const curvature = c.steer * Math.min(tune.lock, lateral / Math.max(1, speed2))
  const slope = (sample(c.s + 2).y - p.y) * 0.5 * Math.cos(c.hdg)
  const resistance = 0.15 + (tune.drag + drag) * speed2 + 0.22 * (1 - c.throttle)
  const accel = longitudinal - resistance - 9.81 * slope
  const speed = !c.throttle && !c.v ? 0 : clamp(c.v + accel * dt, 0, 56)
  const travel = 0.5 * (speed + c.v) * dt
  c.v = speed

  // Turn in world space, then take out the rotation of the road beneath
  // the car. A straight steering wheel does not follow a bend.
  const turn = curvature * travel
  const direction = c.hdg + turn * 0.5
  const dd = travel * Math.sin(direction)
  c.s += (travel * Math.cos(direction)) / Math.max(0.4, 1 - (c.d + dd * 0.5) * p.k)
  c.d += dd
  const next = sample(c.s)
  c.hdg = angle(c.hdg + turn + p.angle - next.angle)
  barrier(c, next, stock)
}

const halfLength = (c, stock) => (stock && c.carId === 'vitara' ? 2.17 : 2)
const halfWidth = 0.88

function barrier(c, p, stock) {
  if (Math.abs(c.d) < 10) return
  const side = Math.sign(c.d)
  const edge = side < 0 ? 'left' : 'right'
  if (Math.abs(c.d) + 3 < p[edge]) return
  // Where a run-off area narrows, even a parallel car can hit the wall.
  const slope = side * (sample(c.s + 0.5)[edge] - sample(c.s - 0.5)[edge])
  const wall = Math.atan2(slope, Math.max(0.4, 1 - side * p[edge] * p.k))
  const relative = c.hdg - wall
  const reach = halfLength(c, stock) * Math.abs(Math.sin(relative)) + halfWidth * Math.abs(Math.cos(relative))
  const limit = p[edge] - reach / Math.cos(wall)
  if (Math.abs(c.d) <= limit) return
  c.d = side * limit
  const outward = side * Math.sin(relative)
  if (outward > 0) {
    c.v *= 0.8 * (1 - outward)
    // Let sustained contact turn the nose away without snapping the camera.
    const deflection = Math.min(0.06, 1.1 * Math.asin(outward))
    c.hdg = angle(c.hdg - side * Math.sign(Math.cos(relative)) * deflection)
  }
}

function body(c, stock) {
  const p = locate(c.s, c.d)
  const yaw = p.angle + c.hdg
  return { c, p, x: Math.sin(yaw), z: -Math.cos(yaw), length: halfLength(c, stock) }
}

// Separate along the shallowest of the two cars' four box axes. A contact
// correction may push a car backwards but must never grant timing distance.
function separate(a, x, z, depth, impulse, stock) {
  const c = a.c
  const along = x * Math.sin(a.p.angle) - z * Math.cos(a.p.angle)
  const across = x * Math.cos(a.p.angle) + z * Math.sin(a.p.angle)
  c.s -= Math.max(0, along * depth) / Math.max(0.4, 1 - c.d * a.p.k)
  c.d -= across * depth * 0.5
  c.v = clamp(c.v - impulse * (x * a.x + z * a.z), 0, 56)
  barrier(c, sample(c.s), stock)
}

function contact(a, b, stock) {
  const dx = b.p.x - a.p.x,
    dz = b.p.z - a.p.z
  let depth = Infinity,
    nx,
    nz
  for (const h of [a, b]) {
    for (const forward of [true, false]) {
      const x = forward ? h.x : -h.z,
        z = forward ? h.z : h.x
      const radius = (v) => v.length * Math.abs(x * v.x + z * v.z) + halfWidth * Math.abs(x * v.z - z * v.x)
      const distance = dx * x + dz * z
      const overlap = radius(a) + radius(b) - Math.abs(distance)
      if (overlap <= 0) return
      if (overlap < depth) {
        depth = overlap
        nx = x * (Math.sign(distance) || 1)
        nz = z * (Math.sign(distance) || 1)
      }
    }
  }
  const closing = a.c.v * (a.x * nx + a.z * nz) - b.c.v * (b.x * nx + b.z * nz)
  const impulse = Math.max(0, closing) * 0.55
  separate(a, nx, nz, depth, impulse, stock)
  separate(b, -nx, -nz, depth, impulse, stock)
}

const solid = (c) => !c.finish && !c.dnf && !c.ghost
export function traffic(cars, stock) {
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i]
    if (!solid(a)) continue
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j]
      if (!solid(b) || Math.abs(a.d - b.d) > 5) continue
      const gap = wrap(b.s - a.s + LENGTH / 2) - LENGTH / 2
      if (Math.abs(gap) < 14) contact(body(a, stock), body(b, stock), stock)
    }
  }
}
