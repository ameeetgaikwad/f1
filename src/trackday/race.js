import { LENGTH } from '../circuit/track.js'
import { cleanName } from '../net/name-rules.js'
import { carById } from './roster.js'
import { automatic, drive, park, traffic } from './driving.js'

export const DT = 1 / 60
const countdown = 3
const secondsPerLap = 600
const finishWindow = 180

export function race(players, { laps = 1, performance = 'equal' } = {}) {
  if (![0, 1, 3, 5].includes(laps)) laps = 1
  const cars = players.map(({ id, carId, name }, i) => {
    if (!carById(carId)) throw new RangeError('Unknown Track Day car')
    const car = {
      id,
      carId,
      name: cleanName(name) || 'Driver',
      s: -5 - i * 7,
      d: i % 2 ? 2.65 : -2.65,
      hdg: 0,
      headlights: false,
      ghost: 0,
      lap: 0,
      split: 0,
      last: 0,
      best: 0,
      finish: 0,
      dnf: false,
    }
    park(car)
    return car
  })
  return {
    phase: laps ? 'race' : 'practice',
    tick: laps ? -countdown / DT : 0,
    laps,
    performance: performance === 'stock' ? 'stock' : 'equal',
    cars,
    done: false,
  }
}

export function order(a, b) {
  if (a.finish || b.finish) return (a.finish || Infinity) - (b.finish || Infinity)
  return a.dnf - b.dnf || b.s - a.s
}

function cutoff(state) {
  if (state.phase === 'practice') return Infinity
  // A connected but idle player must not strand the room at the flag.
  let deadline = state.laps * secondsPerLap
  for (const car of state.cars) {
    if (car.finish) deadline = Math.min(deadline, car.finish + finishWindow)
  }
  return deadline
}

// Each lap owns one forward crossing of its unwrapped line. Reversing over
// the stripe and returning cannot start or finish the same lap twice.
function timing(car, before, state) {
  const line = car.lap * LENGTH
  if (before >= line || car.s < line) return
  const time = (state.tick - 1 + (line - before) / (car.s - before)) * DT
  // The winner's fractional crossing can put the cutoff inside this tick.
  if (time > cutoff(state)) return
  if (car.lap) {
    car.last = time - car.split
    car.best = Math.min(car.best || Infinity, car.last)
    if (car.lap === state.laps) {
      car.finish = time
      park(car)
      return
    }
  }
  car.split = time
  car.lap++
}

export function play(state, controls = {}) {
  if (state.done) return
  state.tick++
  const stock = state.performance === 'stock'
  for (const car of state.cars) {
    const input = controls[car.id]
    const reset = input?.reset === true
    if (reset) input.reset = false
    if (car.finish) continue
    if (car.dnf) {
      park(car)
      continue
    }
    car.headlights = input?.headlights === true
    if (state.tick <= 0) continue
    if (reset) {
      // Rejoin on the same side, stationary. Keep distance and all clocks.
      park(car)
      car.d = car.d < 0 ? -3.5 : 3.5
      car.hdg = 0
      car.ghost = 1.5 / DT
      continue
    }
    if (car.ghost) car.ghost--
    const before = car.s
    drive(car, input, stock, DT)
    timing(car, before, state)
  }

  if (state.tick > 0) {
    traffic(state.cars, stock)
    // Impacts change wheel speed too. Report the resulting gear and RPM.
    for (const car of state.cars) automatic(car, stock)
  }
  classify(state)
}

// Leaving the room can settle the result between ticks.
export function classify(state) {
  if (state.phase === 'practice') return

  if (state.tick * DT >= cutoff(state)) {
    for (const car of state.cars) {
      if (!car.finish) {
        car.dnf = true
        park(car)
      }
    }
  }
  state.done = state.cars.every((car) => car.finish || car.dnf)
}
