// A deliberately crude driver for Beginner checks. It holds one fixed
// steering amount in the bend's direction while inside each bend, starts
// and stops late, and keeps the accelerator floored. Bends are read from
// the road's curvature, so the short kinks between named turns count too.
import { DT } from '../../src/race/race.js'
import { LENGTH, sample, wrap } from '../../src/circuit/track.js'

export const BENDS = []
{
  let bend = null
  for (let s = 0; s < LENGTH; s += 2) {
    const k = sample(s).k
    const dir = Math.abs(k) > 0.001 ? Math.sign(k) : 0
    if (dir && bend?.dir === dir && s - bend.end < 25) bend.end = s
    else if (dir) BENDS.push((bend = { s, end: s, dir }))
  }
}
export const bendAt = (s) => BENDS.find((b) => s >= b.s && s < b.end)

// The steering a crude driver wants right now: a fixed amount in the bend's
// direction, and with `correct`, a nudge back towards the middle on a
// straight once the car is within 3 m of the painted edge and not already
// heading back. Network and browser checks use it without a delay.
export function crudeSteer(c, { amount = 1, correct = 0 } = {}) {
  const bend = bendAt(c.s < 0 ? -1 : wrap(c.s))
  if (bend) return bend.dir * amount
  const outward = Math.sign(c.d) * (c.hdg + c.slip) > -0.004
  return correct && Math.abs(c.d) > sample(c.s).width - 3 && outward ? -Math.sign(c.d) * correct : 0
}

// `late` replays that steering the given seconds behind, so each turn-in
// and each release happens late by the same reaction time.
export function crudeDriver({ amount = 1, late = 0.3, correct = 0 } = {}) {
  const queue = []
  return function control(c) {
    queue.push(crudeSteer(c, { amount, correct }))
    const steer = queue.length > Math.round(late / DT) ? queue.shift() : 0
    return { gas: 1, brake: 0, steer }
  }
}
