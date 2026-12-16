// Test-only L3 double. Preload in a child so the real HTTP and socket handlers,
// GP simulation and network client run unchanged, even before L3 lands.
import { registerHooks } from 'node:module'

const server = new URL('../../server/trackday.js', import.meta.url).href
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === server && specifier === '../src/trackday/race.js')
      return { shortCircuit: true, url: import.meta.url }
    return next(specifier, context)
  },
})

export const DT = 1 / 60
export function race(players, settings) {
  return {
    ...settings,
    phase: 'race',
    tick: -7, // GO falls between ordinary snapshots.
    cars: players.map((player) => ({ ...player, s: 0, finish: 0, dnf: false, resets: 0 })),
    done: false,
  }
}

export function play(state, controls) {
  state.tick++
  for (const car of state.cars) {
    const input = controls[car.id]
    car.steer = input?.steer ?? 0
    car.throttle = input?.gas ?? 0
    car.brake = input?.brake ?? 0
    car.headlights = input?.headlights ?? false
    if (input?.reset) {
      car.resets++
      input.reset = false
    }
    if (state.tick <= 0 || car.dnf || car.finish) continue
    car.s += car.throttle
    if (car.s >= 5) car.finish = state.tick * DT
  }
  // Deliberately leave DNF handling to the room. Skip long idle periods only
  // in the deadline tests so the suite never has to wait for a real timeout.
  state.done = state.cars.every((car) => car.finish)
  if (state.tick === 1 && process.env.SKIP_TO_LIMIT) state.tick = 1800 / DT - 2
  if (process.env.SKIP_TO_FLAG && state.cars[0].finish && state.tick < 75 / DT) state.tick += 75 / DT - 2
}
