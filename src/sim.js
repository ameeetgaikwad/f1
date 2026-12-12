// This module runs identically on the server, the predicting client and in tests.
// SI units. Positive steer, heading, yaw, sideslip and track offset point right.
import { HALF_WIDTH, LENGTH, locate, sample, wrap } from './track.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const unit = (v) => clamp(v, 0, 1)
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v))
const wall = 6,
  wheelbase = 3.6,
  frontWeight = 0.46
const mechanical = 15.3,
  aero = 0.0057
const gearMax = [32, 43, 53, 63, 72, 80, 87, 96]

export function gearInfo(v) {
  let i = 0
  while (i < gearMax.length - 1 && v >= gearMax[i]) i++
  return { gear: i + 1, rpm: Math.round(clamp((v / gearMax[i]) * 12700, 4200, 14400)) }
}

// Reference apex speed at ~72% of dry grip, leaving headroom for adjusting line.
export function cornerSpeed(radius) {
  return Math.min(92, Math.sqrt((0.72 * mechanical) / Math.max(0.0001, 1 / radius - 0.72 * aero)))
}

function restore(car, d) {
  Object.assign(car, {
    v: 0,
    d,
    hdg: 0,
    yaw: 0,
    slip: 0,
    steer: 0,
    brake: 0,
    draft: 0,
    off: false,
    skid: 0,
    impact: 0,
  })
  return car
}

export function makeCar(i) {
  return restore({ i, s: -5 - i * 7, setup: 0 }, i % 2 ? 2.65 : -2.65)
}

export function resetCar(car) {
  // Rejoining never awards distance or rewinds lap state.
  return restore(car, car.d < 0 ? -3.3 : 3.3)
}

// Maximum rack angle shrinks with speed to give keyboard and touch steering
// useful resolution. Releasing the wheel centres the tyres, never the chassis.
const lock = (v) => Math.min(0.47, 0.033 + 84 / (v * v + 126))

// Smooth build to peak lateral force, followed by a loss of grip when sliding.
function tyre(slip) {
  const a = Math.abs(slip)
  return a <= 1 ? slip * (2 - a) : Math.sign(slip) * (0.7 + 0.3 / (1 + (a - 1) ** 2))
}

export function step(c, input, dt) {
  const v = c.v,
    v2 = v * v
  const b = (c.brake = unit(input.brake)),
    gas = unit(input.gas) * (1 - b)
  const target = clamp(input.steer, -1, 1) * lock(v)
  const tau = target === 0 ? 0.078 : target * c.steer < 0 ? 0.09 : 0.135
  c.steer += (target - c.steer) * (1 - Math.exp(-dt / tau))
  c.impact = Math.max(0, c.impact - dt * 2.5)
  const edge = unit((Math.abs(c.d) - HALF_WIDTH + 0.2) / 0.4)
  const wing = c.setup === 1 ? 1 : c.setup === 2 ? -1 : 0
  const grip = (mechanical + aero * v2 * (1 + 0.16 * wing)) * (1 - 0.56 * edge)
  const thrust = Math.min(13 + v * 0.057, 920 / Math.max(1, v)) * gas * (1 - 0.7 * edge)
  const drag = 0.45 + v2 * 0.00113 * (1 + 0.105 * wing) * (1 - 0.23 * c.draft) + edge * (1 + v * 0.31)
  const brake = Math.min(54, grip * 1.02) * b

  // Single-track vehicle dynamics. Slip angles are relative to each axle's
  // actual velocity. Braking and driving consume part of the tyre force budget.
  const u = Math.max(10, v * Math.cos(c.slip)),
    w = v * Math.sin(c.slip)
  const a = wheelbase * (1 - frontWeight),
    r = wheelbase * frontWeight
  const af = (c.steer - Math.atan2(w + a * c.yaw, u)) / 0.115
  const ar = -Math.atan2(w - r * c.yaw, u) / 0.105
  const load = 0.078 * b - (0.05 * thrust) / grip
  const lateralRear = Math.sqrt(Math.max(0.1, 1 - (0.9 * b) ** 2 - ((0.69 * thrust) / grip) ** 2))
  const fyf = grip * frontWeight * (1 + load) * Math.sqrt(1 - (0.94 * b) ** 2) * tyre(af)
  const fyr = grip * (1 - frontWeight) * (1 - load) * 1.055 * lateralRear * tyre(ar)
  const front = fyf * Math.cos(c.steer)
  const ax = thrust - brake - fyf * Math.sin(c.steer)
  const ay = front + fyr
  const p = sample(c.s)
  const climb = 9.81 * (sample(c.s + 2).y - p.y) * 0.5 * Math.cos(c.hdg + c.slip)
  const accel = (ax + brake) * Math.cos(c.slip) + ay * Math.sin(c.slip) - brake - drag - climb
  const yawRate = c.yaw + ((a * front - r * fyr) / 1.95) * dt
  const slipRate = (ay * Math.cos(c.slip) - ax * Math.sin(c.slip)) / Math.max(10, v) - c.yaw
  // At parking speeds use the kinematic solution, avoiding an ill-conditioned
  // slip estimate as the longitudinal speed approaches zero.
  const dynamic = unit((v - 10) / 7)
  const tangent = Math.tan(c.steer)
  const yaw = dynamic * yawRate + ((1 - dynamic) * v * tangent) / wheelbase
  const slip = dynamic * (c.slip + slipRate * dt) + (1 - dynamic) * Math.atan(frontWeight * tangent)
  c.skid = dynamic * unit((Math.max(Math.abs(af), Math.abs(ar)) - 0.72) * 1.25)
  c.v = clamp(v + accel * dt, 0, 103)

  // Integrate in track coordinates while keeping inertia in the world frame.
  // A car travelling straight on a bend therefore runs wide even at low speed.
  const turn = (c.yaw + yaw) * dt * 0.5
  const direction = c.hdg + 0.5 * (turn + c.slip + slip)
  const travel = (c.v + v) * dt * 0.5
  const dd = travel * Math.sin(direction)
  c.s += (travel * Math.cos(direction)) / (1 - (c.d + 0.5 * dd) * p.k)
  c.d += dd
  c.hdg = angle(c.hdg + turn + p.angle - sample(c.s).angle)
  c.yaw = yaw
  c.slip = clamp(slip, -Math.PI / 2, Math.PI / 2)
  if (Math.abs(c.d) > wall) {
    const side = Math.sign(c.d)
    c.d = side * wall
    const normal = Math.sin(c.hdg + c.slip) * side
    if (normal > 0) {
      c.impact = Math.max(c.impact, unit((c.v * normal) / 12))
      // Tangential friction dissipates energy in glancing contact. Do not
      // bounce the nose back into the lane: the driver must steer away.
      c.v = Math.min(c.v, Math.max(2, c.v * (0.85 - 0.77 * normal)))
      c.hdg = angle(c.hdg - side * 0.6 * normal)
      c.slip = 0
      c.yaw = 0
    }
  }
  c.off = Math.abs(c.d) > HALF_WIDTH
}

function impact(a, b, delta) {
  a.impact = b.impact = Math.max(a.impact, b.impact, unit(delta / 12))
}

// Cars on adjacent laps can meet. Resolve pair contacts on the shortest arc,
// keeping each car's unwrapped distance and therefore its own lap number.
export function collisions(cars, dt) {
  for (const c of cars) c.draft = Math.max(0, c.draft - dt * 2)
  for (let i = 0; i < cars.length; i++)
    for (let j = i + 1; j < cars.length; j++) {
      const x = cars[i],
        y = cars[j]
      const gap = wrap(y.s - x.s + LENGTH / 2) - LENGTH / 2
      const ds = Math.abs(gap)
      if (ds > 50) continue
      const [a, b] = gap > 0 ? [x, y] : [y, x]
      const dd = Math.abs(b.d - a.d)
      if (b.v > 28 && dd < 3 && ds > 4) a.draft = Math.max(a.draft, unit((50 - ds) / 35) * (1 - dd / 3))
      if (ds >= 5.15 || dd >= 2.05) continue
      if (5.15 - ds < 2.05 - dd) {
        const push = (5.15 - ds) * 0.5
        a.s -= push
        b.s += push
        const closing = Math.max(a.v - b.v, 0)
        impact(a, b, closing)
        a.v -= closing * 0.75
        b.v += closing * 0.35
      } else {
        const [left, right] = a.d < b.d ? [a, b] : [b, a]
        const mid = clamp((a.d + b.d) * 0.5, -wall + 1.025, wall - 1.025)
        left.d = mid - 1.025
        right.d = mid + 1.025
        const closing = Math.max(
          0,
          left.v * Math.sin(left.hdg + left.slip) - right.v * Math.sin(right.hdg + right.slip),
        )
        impact(left, right, closing)
        const impulse = Math.min(3, closing * 0.56)
        left.slip -= impulse / Math.max(10, left.v)
        right.slip += impulse / Math.max(10, right.v)
        for (const car of [left, right]) car.v = Math.max(0, car.v - impulse * 0.12)
      }
    }
}

// One shared speed plan. Walk backwards from corners to find where a car
// must start braking. The second pass carries braking across the start line.
const count = Math.ceil(LENGTH / 1.5),
  spacing = LENGTH / count
const speeds = Array.from({ length: count }, (_, i) => cornerSpeed(1 / Math.abs(sample(i * spacing).k)))
for (let i = count * 2 - 1; i >= 0; i--) {
  const next = speeds[(i + 1) % count],
    decel = 11 + 0.0048 * next * next
  speeds[i % count] = Math.min(speeds[i % count], Math.sqrt(next * next + 2 * decel * spacing))
}

export function botInput(c, cars, dt) {
  const pace = 0.9 + 0.023 * ((c.i * 3) % 5)
  const look = 5.4 + c.v * 0.55
  const p = locate(c.s, c.d)
  const k = sample(c.s + look).k
  let lane = clamp(k * 60, -0.9, 0.9) + (c.i % 2 ? 1 : -1) * 0.24
  let speed = speeds[Math.floor(wrap(c.s + c.v * dt) / spacing)] * pace
  let nearest = 42,
    passTarget = null,
    lo = -3.15,
    hi = 3.15,
    obstacle = null
  for (const other of cars) {
    if (other === c) continue
    const gap = wrap(other.s - c.s + LENGTH / 2) - LENGTH / 2
    if (gap < -7 || gap > 100) continue
    const dd = c.d - other.d
    if (gap < 8 && Math.abs(dd) > 1.3 && other.v > 3) {
      if (dd < 0) hi = Math.min(hi, other.d - 3.05)
      else lo = Math.max(lo, other.d + 3.05)
    }
    if (gap > 0 && Math.abs(dd) < 2.5) {
      const stopped = other.v < 2.5
      const follow = Math.sqrt(
        other.v ** 2 + Math.max(0, gap - (stopped ? 11 : 7.8)) * 2 * (9 + 0.003 * c.v * c.v),
      )
      if (stopped && gap < 11.5) obstacle = other
      speed = Math.min(speed, Math.max(2.2, follow))
    }
    if (gap < 0 || gap >= nearest || (Math.abs(dd) > 3.8 && gap > 8)) continue
    nearest = gap
    passTarget = other
  }
  if (passTarget) {
    const dd = c.d - passTarget.d
    const side = passTarget.d > 1 ? -1 : passTarget.d < -1 ? 1 : Math.sign(dd) || 1
    const pass = Math.abs(dd) > 2.2 && nearest < 14 ? Math.sign(dd) : side
    lane += pass * Math.max(0, 3.2 - (lane - passTarget.d) * pass) * unit((42 - nearest) / 24)
  }
  lane = clamp(lane, lo, hi)
  if (obstacle && Math.abs(lane - obstacle.d) < 2.65) speed = obstacle.v
  const aim = locate(c.s + (obstacle && c.v < 5 ? 3.2 : look), lane)
  const dx = aim.x - p.x,
    dz = aim.z - p.z
  const error = Math.atan2(dx, -dz) - p.angle - c.hdg - c.slip
  const curvature = (2 * Math.sin(error)) / Math.hypot(dx, dz)
  const rearSlip = c.slip - (c.yaw * wheelbase * frontWeight) / Math.max(10, c.v)
  const saving = unit((c.v - 15) / 3) * unit((Math.abs(rearSlip) - 0.068) * 18)
  const steer = clamp(
    (curvature * (wheelbase + 0.0008 * c.v * c.v)) / lock(c.v) + Math.sign(rearSlip) * saving,
    -1,
    1,
  )
  const pedal =
    (speed - c.v) * 0.36 + (0.45 + c.v * c.v * 0.00113) / Math.min(13 + c.v * 0.057, 920 / Math.max(1, c.v))
  return { steer, gas: unit(pedal) * (1 - saving), brake: unit(-pedal) * (1 - saving) }
}
