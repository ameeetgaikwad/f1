import { LENGTH } from './track.js'
import { makeCar, collisions, botInput, resetCar, step } from './sim.js'
export const DT = 1 / 60
export const neutral = { steer: 0, gas: 0, brake: 0 }

export function race(entries, laps) {
  const cars = entries.map((p, i) => ({ ...makeCar(i), ...p, lap: 0, last: 0, best: 0, split: 0, finish: 0 }))
  return { cars, laps, tick: -252, done: false, firstHuman: 0 }
}
export function order(a, b) {
  if (a.finish || b.finish) return (a.finish || Infinity) - (b.finish || Infinity)
  return b.s - a.s
}
export function play(state, controls) {
  if (state.done || ++state.tick <= 0) return
  const time = state.tick * DT,
    active = state.cars.filter((c) => !c.finish)
  for (const car of active) {
    const input = car.bot ? botInput(car, active, DT) : controls[car.id] || neutral
    if (input.reset) {
      resetCar(car)
      input.reset = false
    }
    const before = car.s
    step(car, input, DT)
    const line = car.lap * LENGTH
    if (car.s >= line) {
      const t = before >= line ? time - DT : time - (DT * (car.s - line)) / (car.s - before)
      if (car.lap) {
        car.last = t - car.split
        car.best = Math.min(car.best || Infinity, car.last)
      }
      car.split = t
      if (car.lap === state.laps) {
        car.finish = t
        car.v = 0
        if (!car.bot && !state.firstHuman) state.firstHuman = t
      } else car.lap++
    }
  }
  collisions(
    active.filter((c) => !c.finish),
    DT,
  )
  state.done =
    state.cars.every((c) => c.bot || c.finish) ||
    (state.firstHuman > 0 && time - state.firstHuman > 75) ||
    (Number.isFinite(state.laps) && time > 1800)
}
