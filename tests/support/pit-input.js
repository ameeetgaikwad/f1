// A test driver using the same pedals and steering range available to a
// human. All waypoints are metres from the first timing line on the lap.
import { lock } from '../../src/sim/sim.js'
import { boxDistance, PIT_OUT, FAST_LANE, BOX_X, pitStation } from '../../src/circuit/pitlane.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const unit = (v) => clamp(v, 0, 1)
const ease = (v) => unit(v) ** 2 * (3 - 2 * unit(v))
export function pitInput(c, hard = false) {
  if (c.pitService || c.pitApproach) return { steer: 0, gas: 0, brake: 0 }
  const s = pitStation(c.s)
  const distance = boxDistance(c)
  const look = 6.5 + c.v * 0.49
  const path = s + look
  let lane = 6.15 + (FAST_LANE - 6.15) * ease((path + 551) / 88)
  let speed = 20.8
  if (c.inPits && !c.pitServed) {
    lane += (BOX_X - FAST_LANE) * ease((42 - distance + look) / 37)
    if (hard) {
      if (distance <= 1.25) return { steer: 0, gas: 0, brake: 1 }
      speed = Math.min(speed, Math.sqrt(2 * 5 * (distance - 1)))
    } else speed = Math.min(24, Math.sqrt(5.8 ** 2 + 2 * 6 * Math.max(0, distance - 13)))
  }
  if (c.pitServed) lane += (c.d - FAST_LANE) * 0.3
  lane -= 15 * ease((path - PIT_OUT) / 94)
  const error = Math.atan2(lane - c.d, look) - c.hdg - c.slip
  const fraction = (2 * Math.sin(error)) / Math.hypot(look, lane - c.d)
  const steer = clamp((fraction * (3.6 + c.v * c.v * 0.0008)) / lock(c.v), -1, 1)
  const pedal = (speed - c.v) * 0.5 + 0.067
  return { steer, gas: unit(pedal), brake: unit(-pedal) }
}
