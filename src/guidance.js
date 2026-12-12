import { TURNS, LENGTH, wrap } from './track.js'
import { brakeDistance, cornerSpeed } from './sim.js'
import { FLOOR } from './damage.js'

// Boards measure to turn-in. The target speed is needed later, as the
// steering load builds. Let the driver accelerate as soon as the apex passes.
const apex = [383, 480, 724, 1299, 1654, 1945, 2279, 2390, 2881, 2994, 3234, 3553, 3814, 3926, 4858]
export function guidance(c) {
  const station = wrap(c.s)
  const condition =
    1 -
    0.086 * c.wear -
    0.072 * c.heat -
    0.086 * Math.max(c.damage[0], c.damage[1], c.damage[2]) -
    0.045 * c.damage[FLOOR]
  let t = TURNS.findIndex((_, i) => station <= apex[i] + 9)
  if (t === -1) t = 0
  const advice = (i) => {
    const turn = TURNS[i]
    const progress = station > apex[i] + 9 ? station - LENGTH : station
    const gap = turn.s - progress
    const distance = apex[i] - progress
    const entry = gap + Math.min(44, (apex[i] - turn.s) * 0.36)
    const target = cornerSpeed(turn.r) * condition
    const need = brakeDistance(c.v, target) / condition + c.v * 0.32 + 3
    return { turn, target, gap, distance, brake: distance > 0 && c.v > target + 1.5 && entry < need }
  }
  const current = advice(t),
    next = advice((t + 1) % TURNS.length)
  // In linked bends the braking point for the next slow corner can fall
  // before the end of the current one. Use the more restrictive instruction.
  if (next.brake && next.target < current.target) return next
  return current
}
