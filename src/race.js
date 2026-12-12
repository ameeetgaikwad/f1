import { pitWork } from './pitlane.js'
import { repairTime } from './damage.js'
import { LENGTH } from './track.js'
import { makeCar, collisions, botInput, resetCar, step } from './sim.js'
import { advanceClock, gridClock, onGrid } from './start.js'
import { validDifficulty } from './difficulty.js'
export const DT = 1 / 60
export const neutral = { steer: 0, gas: 0, brake: 0, clutch: false }

export function race(entries, laps, difficulty = 'hard') {
  const practice = !Number.isFinite(laps)
  const cars = entries.map((p, i) => ({
    ...makeCar(i),
    ...p,
    lap: 0,
    last: 0,
    best: 0,
    split: 0,
    finish: 0,
    start: practice ? 'away' : 'grid',
    penalty: 0,
    reaction: null,
  }))
  return {
    cars,
    laps,
    difficulty: validDifficulty(difficulty),
    // A lost connection can temporarily turn a human into a bot. Keep
    // that fallback at its original pace in a human-only race.
    aiField: cars.some((c) => c.bot),
    ...gridClock(practice),
    done: false,
    firstHuman: 0,
  }
}
export const officialTime = (c) => (c.finish ? c.finish + c.penalty : Infinity)
export function order(a, b) {
  if (a.finish || b.finish) return officialTime(a) - officialTime(b)
  return b.s - a.s
}
export const serviceDuration = (car, practice) => (practice ? 0.75 : Math.max(1.5, repairTime(car)))
export function play(state, controls) {
  if (state.done) return
  const tick = state.tick
  advanceClock(state)
  const time = state.tick * DT,
    active = state.cars.filter((c) => !c.finish)
  for (const car of active) {
    if (onGrid(car, controls[car.id], tick, DT) || tick < 0) continue
    const input = car.bot
      ? botInput(car, active, DT, state.aiField ? state.difficulty : undefined)
      : controls[car.id] || neutral
    // A recovery costs race time. Keep the original damage visible until
    // service completes. Only the server starts or finishes repairs online.
    if (input.reset || (car.bot && (car.wrecked || (car.v < 4 && (car.off || Math.abs(car.hdg) > 1.5))))) {
      input.reset = false
      if (!car.repair && !car.pitApproach && !car.pitService) {
        car.repair = serviceDuration(car, !Number.isFinite(state.laps))
        car.invalid = true
        car.v = car.ax = car.ay = car.yaw = car.skid = car.impact = car.throttle = 0
      }
    }
    if (car.repair) {
      car.repair -= DT
      if (car.repair < 0.00001) {
        resetCar(car)
        car.ghost = 1.6
      }
      continue
    }
    const before = car.s
    if (!pitWork(car, active, DT)) step(car, input, DT)
    // Network inputs are latched between packets. A paddle press is an
    // edge, unlike a pedal position, and must never repeat on its own.
    if (input.shift) input.shift = 0
    const line = car.lap * LENGTH
    if (car.s >= line) {
      const t = before >= line ? time - DT : time - (DT * (car.s - line)) / (car.s - before)
      if (car.lap) {
        car.last = t - car.split
        if (!car.invalid) car.best = Math.min(car.best || Infinity, car.last)
      }
      car.invalid = false
      car.split = t
      if (car.lap === state.laps) {
        car.finish = t
        car.v = 0
        if (!car.bot && !state.firstHuman) state.firstHuman = t
      } else car.lap++
    }
  }
  if (state.tick <= 0) return
  collisions(
    active.filter((c) => !c.finish),
    DT,
  )
  // A bot still on track can beat a human who crossed with a time penalty.
  const classified =
    state.cars.every((c) => c.bot || c.finish) &&
    (state.cars.every((c) => c.finish) || state.cars.every((c) => c.bot || officialTime(c) <= time))
  state.done =
    classified ||
    (state.firstHuman > 0 && time - state.firstHuman > 75) ||
    (Number.isFinite(state.laps) && time > 1800)
}
