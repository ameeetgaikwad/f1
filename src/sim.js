// Metres, seconds and radians. Positive lateral quantities point right.
// The browser, bots and server share this model. Forces are divided by mass.
import { HALF_WIDTH, LENGTH, locate, sample, wrap } from './track.js'
import { ARM, FLOOR, REAR_WING, TYRE, flat, undamaged } from './damage.js'
import { lineCurvature, racingLine } from './line.js'
import { rails } from './contact.js'
export { collisions } from './contact.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const unit = (v) => clamp(v, 0, 1)
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v))
const smooth = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-dt * rate))
const wheelbase = 3.6,
  frontWeight = 0.46
const mechanical = 16.9,
  aero = 0.0045
const gearMax = [31, 42, 52, 62, 71, 80, 88, 96]

export function gearInfo(v) {
  let i = 0
  while (i < gearMax.length - 1 && v >= gearMax[i]) i++
  return { gear: i + 1, rpm: Math.round(clamp((v / gearMax[i]) * 12700, 4200, 14400)) }
}

export function engineSpeed(c) {
  if (c.start && c.start !== 'away') return Math.round(4200 + c.rev * 8600)
  return Math.round(
    Math.min(
      13800,
      gearInfo(c.v).rpm +
        Math.max((c.rev || 0) * 8000, (c.throttle || 0) * 3300 * unit(1 - c.v / 15)) +
        (c.spin || 0) * 1900,
    ),
  )
}

// Reference apex speed below the absolute dry limit. The driver owns the pedals.
export function cornerSpeed(radius) {
  return Math.min(92, Math.sqrt((0.76 * mechanical) / Math.max(0.0001, 1 / radius - 0.76 * aero)))
}
export function brakeDistance(v, target) {
  return Math.max(0, Math.log((10.35 + 0.00465 * v * v) / (10.35 + 0.00465 * target * target)) / 0.0093)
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
    throttle: 0,
    rev: 0,
    draft: 0,
    off: false,
    skid: 0,
    impact: 0,
    spin: 0,
    lockup: 0,
    ax: 0,
    ay: 0,
    kerb: 0,
    heat: 0,
    brakeHeat: 0,
    wear: 0,
    damage: undamaged(),
    wrecked: false,
    repair: 0,
    ghost: 0,
    hitSide: 0,
    hitEnd: 0,
  })
  return car
}
export function makeCar(i) {
  return restore({ i, s: -5 - i * 7, setup: 0, hits: 0 }, i % 2 ? 2.65 : -2.65)
}
export function resetCar(car) {
  // Recovery never awards distance, clears a penalty or rewinds lap state.
  return restore(car, car.d < 0 ? -3.3 : 3.3)
}

// Speed-sensitive input resolution, no heading correction. Ackermann wheel
// angles are rendered separately. A twitch on the straight must not instantly
// move the rack to the lock used in the 180 degree hairpin.
export const lock = (v) => Math.min(0.515, 0.025 + 88 / (v * v + 123))
function tyre(slip) {
  const a = Math.abs(slip)
  return a <= 1 ? slip * (2 - a) : Math.sign(slip) * (0.71 + 0.29 / (1 + (a - 1) ** 2))
}

// Four contact patches share vertical load. Longitudinal load transfer
// responds to braking and drive, lateral transfer unloads the inside tyres.
// A tyre that is heavily loaded has a lower coefficient of friction.
function forces(c, v, dt, engine, wing, brakeDemand, af, ar) {
  const d = c.damage
  const floor = 1 - 0.47 * d[FLOOR]
  const down = aero * v * v * (1 + 0.16 * wing) * floor
  const airFront = down * 0.455 * (1 - 0.365 * (d[0] + d[1])) * (1 - c.draft * 0.18)
  const airRear = down * 0.545 * (1 - 0.74 * d[REAR_WING])
  const friction = mechanical * (1 - 0.15 * c.wear - 0.09 * c.heat ** 2)
  const grip = friction + airFront + airRear
  const transfer = clamp(-c.ax * 0.11, -friction * 0.14, grip * 0.146)
  const frontLoad = friction * frontWeight + airFront + transfer
  const roll = clamp(c.ay / grip, -1, 1) * 0.33
  const bias = 0.563
  let fx = 0,
    fyf = 0,
    fyr = 0,
    twist = 0,
    spin = 0,
    lockup = 0,
    braking = 0,
    drag = 0
  for (let i = 0; i < 4; i++) {
    const front = i < 2,
      side = i % 2 ? 1 : -1
    const split = (front ? frontLoad : grip - frontLoad) * 0.5
    const load = split * (1 - side * roll)
    const shoulder = c.d * side + 0.83
    const outside = unit((shoulder - HALF_WIDTH + 0.05) / 0.57)
    const arm = d[ARM + i],
      rubber = d[TYRE + i],
      puncture = rubber >= flat
    const condition = (1 - 0.53 * arm) * (puncture ? 0.22 : 1 - rubber * 0.43)
    const capacity = Math.max(0.01, load * (1 + 0.085 * side * roll) * (1 - 0.53 * outside) * condition)
    const brake = brakeDemand * (front ? bias : 1 - bias) * 0.5
    const power = front ? 0 : engine * 0.5
    const demand = power - brake
    const toe = side * arm * (front ? 1.52 : 0.93)
    const slip = (front ? af : ar) + toe
    const requested = tyre(slip)
    // At the limit both forces saturate together. Driven wheels lose
    // longitudinal bite progressively as lateral slip increases.
    const share = power > 0 ? 0.87 : 0.34
    const limit = demand < 0 ? capacity * (0.72 + 0.135 * unit((v - 42) / 35)) : capacity
    const usage = Math.min(Math.abs(demand) / limit, Math.sqrt(1 - share * requested ** 2))
    const lock = unit((brake / limit - 1.025) * 5.4) * unit((v - 2) / 7)
    const spinning = unit((power / capacity - 1.04) * 1.92)
    const slide = front ? c.lockup : Math.max(c.spin, c.lockup * 0.45)
    const longitudinal = Math.sign(demand) * usage * limit * (1 - 0.19 * slide)
    const rolling = puncture ? 1.1 + v * 0.075 : rubber * 0.35 + 0.55 * arm
    drag += rolling
    twist += side * (rolling - longitudinal) * 0.81
    fx += longitudinal
    braking += Math.max(0, -longitudinal)
    // Combined slip: hard braking removes turn-in, too much throttle makes
    // the rear step out. The tyre still generates a little sliding force.
    const lateral = Math.sqrt(Math.max(0.038, 1 - (0.96 * usage) ** 2)) * (1 - 0.49 * slide)
    const force = capacity * clamp(requested, -lateral, lateral)
    if (front) fyf += force
    else fyr += force * 1.065
    if (!puncture) {
      spin = Math.max(spin, spinning)
      lockup = Math.max(lockup, lock)
    }
  }
  c.spin = smooth(c.spin, spin, spin > c.spin ? 9 : 16, dt)
  c.lockup = smooth(c.lockup, lockup, lockup > c.lockup ? 10 : 18, dt)
  c.brakeHeat = unit(c.brakeHeat + dt * ((braking * v) / 3100 - c.brakeHeat * (0.09 + 0.0028 * v)))
  return { fx: fx - drag, fyf, fyr, twist }
}

export function step(c, input, dt) {
  const v = c.v,
    v2 = v * v,
    d = c.damage
  c.impact = Math.max(0, c.impact - dt * 2.45)
  c.ghost = Math.max(0, c.ghost - dt)
  c.rev *= Math.exp(-dt * 3.75)
  const gas = c.wrecked ? 0 : unit(input.gas)
  c.throttle = smooth(c.throttle, gas, gas > c.throttle ? 14 : 28, dt)
  c.brake = smooth(c.brake, c.wrecked ? 1 : unit(input.brake), input.brake > c.brake ? 29 : 23, dt)
  const target = clamp(input.steer, -1, 1) * lock(v)
  const rate = target === 0 ? 13.2 : target * c.steer < 0 ? 11.8 : 8.1
  c.steer = smooth(c.steer, target, rate, dt)
  const steer = c.steer + 0.043 * (d[ARM + 1] - d[ARM]) + 0.007 * (d[TYRE + 1] - d[TYRE])
  const edge = unit((Math.abs(c.d) - HALF_WIDTH + 0.48) / 0.72)
  const p = sample(c.s)
  c.kerb = Math.abs(p.k) > 0.006 ? edge * unit(v / 23) : 0
  const wing = c.setup === 1 ? 1 : c.setup === 2 ? -1 : 0
  const startTorque = unit(1 - v / 11)
  const engine =
    Math.min(10.6 + v * 0.072, 915 / Math.max(1, v)) *
    c.throttle *
    (1 - c.brake) *
    (1 - 0.32 * startTorque + 0.65 * c.rev * startTorque) *
    (1 - 0.43 * edge)
  const drag =
    0.39 +
    v2 * 0.00114 * (1 + 0.115 * wing + 0.12 * d[FLOOR]) * (1 - 0.23 * c.draft) +
    edge * (1 + v * 0.26) +
    (1 - c.throttle) * (1 - c.brake) * Math.min(v * 0.096, 1.55)
  // Brake-by-wire curve. At high speed downforce supports a high initial
  // pressure. As velocity falls, easing off prevents a locked front axle.
  const brakeDemand = (14.5 + 0.00391 * v2) * (1 + 0.052 * wing) * c.brake
  const u = Math.max(10, v * Math.cos(c.slip)),
    w = v * Math.sin(c.slip)
  const a = wheelbase * (1 - frontWeight),
    r = wheelbase * frontWeight
  const af = (steer - Math.atan2(w + a * c.yaw, u)) / 0.112
  const ar = -Math.atan2(w - r * c.yaw, u) / 0.105
  const { fx, fyf, fyr, twist } = forces(c, v, dt, engine, wing, brakeDemand, af, ar)
  const front = fyf * Math.cos(steer)
  const ax = fx - fyf * Math.sin(steer),
    ay = front + fyr
  const climb = 9.81 * (sample(c.s + 2).y - p.y) * 0.5 * Math.cos(c.hdg + c.slip)
  const accel = ax * Math.cos(c.slip) + ay * Math.sin(c.slip) - drag - climb
  const yawRate = c.yaw + ((a * front - r * fyr + twist) / 1.95) * dt
  const slipRate = (ay * Math.cos(c.slip) - ax * Math.sin(c.slip)) / Math.max(10, v) - c.yaw
  // Blend to kinematic steering at parking speeds to avoid division by zero.
  const dynamic = unit((v - 10) / 7)
  const tangent = Math.tan(steer)
  const yaw = clamp(dynamic * yawRate + ((1 - dynamic) * v * tangent) / wheelbase, -3, 3)
  const slip = dynamic * (c.slip + slipRate * dt) + (1 - dynamic) * Math.atan(frontWeight * tangent)
  c.skid = Math.max(c.spin, c.lockup, dynamic * unit((Math.max(Math.abs(af), Math.abs(ar)) - 0.72) * 1.25))
  c.heat = unit(c.heat + dt * (c.skid ** 2 * 0.24 + 0.012 * unit(Math.abs(ay) / 19) - 0.088 * c.heat))
  c.wear = unit(c.wear + dt * (0.000034 * v + 0.004 * c.skid * c.skid))
  c.v = clamp(v + accel * dt, 0, 103)
  if (c.v < 0.07 && (!gas || c.wrecked)) c.v = 0
  c.ax = smooth(c.ax, (c.v - v) / dt, 16, dt)
  c.ay = smooth(c.ay, dynamic * ay + (1 - dynamic) * v * yaw, 15, dt)

  // Integrate in track coordinates while keeping inertia in the world frame.
  const turn = (c.yaw + yaw) * dt * 0.5
  const direction = c.hdg + 0.5 * (turn + c.slip + slip)
  const travel = (c.v + v) * dt * 0.5
  const dd = travel * Math.sin(direction)
  c.s += (travel * Math.cos(direction)) / Math.max(0.38, 1 - (c.d + 0.5 * dd) * p.k)
  c.d += dd
  c.hdg = angle(c.hdg + turn + p.angle - sample(c.s).angle)
  c.yaw = yaw
  c.slip = clamp(slip, -Math.PI / 2, Math.PI / 2)
  rails(c)
  c.off = Math.abs(c.d) > HALF_WIDTH || c.impact > 0.05
}

// One shared speed plan. Walk backwards from corners to find where a car
// must start braking. The second pass carries braking across the start line.
const count = Math.ceil(LENGTH / 1.5),
  spacing = LENGTH / count
const speeds = Array.from({ length: count }, (_, i) => {
  const s = i * spacing
  const raw = Math.abs(sample(s).k),
    smooth = Math.abs(lineCurvature(s))
  const curvature = Math.max(raw * 0.61, Math.min(raw * 0.38 + smooth * 0.62, Math.max(raw, 0.019)))
  return cornerSpeed(1 / curvature)
})
for (let i = count * 2 - 1; i >= 0; i--) {
  const next = speeds[(i + 1) % count],
    decel = 8.8 + 0.0039 * next * next
  speeds[i % count] = Math.min(speeds[i % count], Math.sqrt(next * next + 2 * decel * spacing))
}

export function botInput(c, cars, dt) {
  const pace = 0.91 + 0.019 * ((c.i * 3) % 5)
  const look = 5.4 + c.v * 0.55
  const p = locate(c.s, c.d)
  const k = sample(c.s + look).k
  let lane = racingLine(c.s + look) * 0.64 + (c.i % 2 ? 1 : -1) * 0.17
  let speed = speeds[Math.floor(wrap(c.s + c.v * dt) / spacing)] * pace
  let nearest = 45,
    passTarget = null,
    lo = -2.95,
    hi = 2.95,
    obstacle = null
  for (const other of cars) {
    if (other === c || other.ghost || other.repair) continue
    const gap = wrap(other.s - c.s + LENGTH / 2) - LENGTH / 2
    if (gap < -7 || gap > 100) continue
    const dd = c.d - other.d
    if (gap < 9 && Math.abs(dd) > 1.3 && other.v > 3) {
      if (dd < 0) hi = Math.min(hi, other.d - 2.8)
      else lo = Math.max(lo, other.d + 2.8)
    }
    if (gap > 0 && Math.abs(dd) < 2.5) {
      const stopped = other.v < 2.5
      const follow = Math.sqrt(
        other.v ** 2 + Math.max(0, gap - (stopped ? 11 : 9.2)) * 2 * (9 + 0.003 * c.v * c.v),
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
    if (Math.abs(dd) < 3.6 && nearest < 20 && Math.abs(k) > 0.022) speed *= 0.95
    const side = passTarget.d > 1 ? -1 : passTarget.d < -1 ? 1 : Math.sign(dd) || 1
    const pass = Math.abs(dd) > 2.2 && nearest < 14 ? Math.sign(dd) : side
    lane += pass * Math.max(0, 2.97 - (lane - passTarget.d) * pass) * unit((46 - nearest) / 30)
  }
  lane = clamp(lane, lo, hi)
  if (obstacle && Math.abs(lane - obstacle.d) < 2.65) speed = obstacle.v
  const aim = locate(c.s + (obstacle && c.v < 5 ? 3.2 : look), lane)
  const dx = aim.x - p.x,
    dz = aim.z - p.z
  const error = Math.atan2(dx, -dz) - p.angle - c.hdg - c.slip
  const curvature = (2 * Math.sin(error)) / Math.hypot(dx, dz)
  const rearSlip = c.slip - (c.yaw * wheelbase * frontWeight) / Math.max(10, c.v)
  const saving = unit((c.v - 15) / 3) * unit((Math.abs(rearSlip) - 0.054) * 16)
  const steer = clamp(
    ((curvature * (wheelbase + 0.0008 * c.v * c.v)) / lock(c.v)) * (1 - saving) +
      Math.sign(rearSlip) * saving,
    -1,
    1,
  )
  const pedal =
    (speed - c.v) * 0.36 + (0.45 + c.v * c.v * 0.00113) / Math.min(13 + c.v * 0.057, 920 / Math.max(1, c.v))
  return { steer, gas: unit(pedal) * (1 - saving), brake: unit(-pedal) * (1 - saving) }
}
