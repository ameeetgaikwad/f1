// The last hairpin leads to a level start straight. In this section world
// x is track offset and -z is signed station, including across the lap line.
import { wrap, sample } from './track.js'
import { ARM, TYRE } from '../sim/damage.js'

export const PIT_IN = -441,
  PIT_OUT = 150,
  PIT_LEFT = 16.1,
  PIT_RIGHT = 27.55
export const ENTRY = -553,
  EXIT = 262,
  BOX_X = 25.5,
  FAST_LANE = 18.7
export const PIT_SPEED = 80 / 3.6
export const boxStation = (team) => 36 - 36 * team
export const pitStation = (s) => wrap(s + 900) - 900
export const teamOf = (c) => Math.floor((c.driver ?? 0) / 2)
export const boxDistance = (c) => boxStation(teamOf(c)) - pitStation(c.s)
export function divided(s) {
  const a = pitStation(s)
  return a >= PIT_IN && a < PIT_OUT
}
export function mergeLane(s) {
  const a = pitStation(s)
  return (a >= ENTRY && a < PIT_IN) || (a >= PIT_OUT && a < EXIT)
}
const smooth = (t) => t * t * (3 - 2 * t)
const entryWidth = sample(ENTRY).right,
  exitWidth = sample(EXIT).right
export function outerEdge(s) {
  const a = pitStation(s)
  if (a >= ENTRY && a < PIT_IN)
    return entryWidth + (PIT_RIGHT - entryWidth) * smooth((a - ENTRY) / (PIT_IN - ENTRY))
  if (a >= PIT_IN && a < PIT_OUT) return PIT_RIGHT
  if (a >= PIT_OUT && a < EXIT)
    return PIT_RIGHT + (exitWidth - PIT_RIGHT) * smooth((a - PIT_OUT) / (EXIT - PIT_OUT))
  return sample(s).right
}
export function pitAsphalt(s, d) {
  if (d < 9) return false
  const a = pitStation(s)
  if (a < ENTRY || a > EXIT) return false
  return (a < PIT_IN || a >= PIT_OUT || d >= PIT_LEFT) && d < outerEdge(s) + 0.1
}

// The limiter normally takes over after entry. Without it the same speed
// rule applies throughout the lane, with at most one penalty per visit.
export function pitCrossing(c, hard = false) {
  const inside = c.d > 15 && divided(c.s)
  if (inside && (!c.inPits || hard) && !c.pitSpeeding && c.v > PIT_SPEED + 0.14) {
    c.penalty = (c.penalty || 0) + 5
    c.pitSpeeding = true
  }
  c.inPits = inside
  if (!inside) {
    c.pitSpeeding = c.limiting = c.pitServed = false
    c.pitTotal = 0
  }
}
export function occupied(c, cars) {
  return cars.some(
    (other) =>
      other !== c &&
      !other.finish &&
      (other.pitService ||
        other.pitApproach ||
        (other.inPits && other.d > 22 && Math.abs(boxDistance(other)) < 6.1 && other.pitServed)) &&
      teamOf(other) === teamOf(c),
  )
}
function beginService(c) {
  c.pitTotal = 2.65 + (c.damage[0] || c.damage[1] ? 5 : 0)
  c.pitService = c.pitTotal
}
function align(c, dt) {
  const remaining = c.pitApproach
  const t = Math.max(0, 1 - dt / remaining)
  // Quadratic ease-out, anchored to this occurrence of the team's box.
  const ds = boxDistance(c) * (1 - t * t)
  c.s += ds
  c.d += (BOX_X - c.d) * (1 - t * t)
  c.hdg *= t * t
  c.steer *= t * t
  c.v = ds / dt
  c.ax = c.ay = c.yaw = c.slip = c.spin = c.lockup = c.skid = c.throttle = c.impact = c.shiftTime = 0
  c.brake = 0.75
  c.gear = 1
  c.limiter = c.limiting = false
  c.pitApproach = Math.max(0, remaining - dt)
  c.wheelSlip = [0, 0, 0, 0]
  if (c.pitApproach < 0.00001) {
    c.s += boxDistance(c)
    c.d = BOX_X
    c.v = c.pitApproach = c.hdg = c.steer = 0
    beginService(c)
  }
}
// Hard drivers park within the marked bay. The crew works where they stop.
const boxTolerance = 2
export const missedBox = (gap, hard) => gap < (hard ? -boxTolerance : 0)
export function inBox(c) {
  return Math.abs(boxDistance(c)) <= boxTolerance && Math.abs(c.d - BOX_X) <= 1 && Math.abs(c.hdg) <= 0.35
}
export function pitWork(c, cars, dt, hard = false) {
  if (!c.inPits || c.pitServed || c.wrecked) return false
  if (c.pitService) {
    c.pitService -= dt
    c.brakeHeat *= Math.exp(-dt * 0.09)
    if (c.pitService < 0.00001) {
      // A tyre and nose change cannot fix a bent upright or damaged floor.
      c.damage = c.damage.slice()
      c.damage.fill(0, 0, 2)
      c.damage.fill(0, TYRE, ARM)
      c.wear = c.heat = c.brake = c.pitService = 0
      c.tyreWear = [0, 0, 0, 0]
      c.surfaceHeat = [0, 0, 0, 0]
      c.pitServed = true
    }
    return true
  }
  if (hard) {
    if (c.v !== 0 || !inBox(c) || occupied(c, cars)) return false
    c.ax = c.ay = c.yaw = c.slip = c.spin = c.lockup = c.skid = c.throttle = c.shiftTime = 0
    c.wheelSlip = [0, 0, 0, 0]
    c.limiter = c.limiting = false
    beginService(c)
    return true
  }
  if (!c.pitApproach) {
    const gap = boxDistance(c)
    if (gap < 0 || gap > 10 || c.d < 22 || c.v > 30 / 3.6 || Math.abs(c.hdg) > 0.7 || occupied(c, cars))
      return false
    c.pitApproach = Math.max(0.65, (2 * gap) / Math.max(6, c.v), Math.abs(BOX_X - c.d) / 2)
  }
  align(c, dt)
  return true
}
