import { pitWork } from './pitlane.js'
import { repairTime } from './damage.js'
import { LENGTH } from './track.js'
import { makeCar, collisions, botInput, resetCar, step } from './sim.js'
import { advanceClock, gridClock, onGrid } from './start.js'
import { validDifficulty } from './difficulty.js'
import { flyingStart, qualifiedEntries, SESSION_SECONDS, IDLE_SECONDS, LINEUP_SECONDS } from './qualifying.js'
export const DT = 1 / 60
export const neutral = { steer: 0, gas: 0, brake: 0, clutch: false }

function field(entries, rolling) {
  return entries.map((p, i) => ({
    ...makeCar(i),
    ...p,
    lap: 0,
    last: 0,
    best: 0,
    split: 0,
    finish: 0,
    start: rolling ? 'away' : 'grid',
    penalty: 0,
    reaction: null,
  }))
}
export function race(entries, laps, { qualifying = false, difficulty = 'hard' } = {}) {
  const practice = !Number.isFinite(laps)
  const phase = practice ? 'practice' : qualifying ? 'qualifying' : 'race'
  const cars = field(entries, practice || qualifying)
  if (phase === 'qualifying') cars.forEach(flyingStart)
  return {
    cars,
    laps,
    phase,
    difficulty: validDifficulty(difficulty),
    // A lost connection can temporarily turn a human into a bot. Keep
    // that fallback at its original pace in a human-only race.
    aiField: cars.some((c) => c.bot),
    ...gridClock(practice || qualifying),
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
  if (state.phase === 'lineup') {
    if (state.tick * DT >= LINEUP_SECONDS) Object.assign(state, gridClock(false), { phase: 'race' })
    return
  }
  const qualifying = state.phase === 'qualifying'
  const time = state.tick * DT,
    active = state.cars.filter((c) => !c.finish)
  // Every qualifier has the road and their team's box to themselves.
  const traffic = qualifying ? [] : active
  for (const car of active) {
    if (qualifying) {
      car.idle = car.absent || (car.v < 0.5 && !car.repair && !car.pitService) ? car.idle + 1 : 0
      if (car.idle * DT >= IDLE_SECONDS) {
        car.finish = time
        car.v = 0
        continue
      }
      if (car.absent) continue
    }
    if (onGrid(car, controls[car.id], tick, DT) || tick < 0) continue
    const input = car.bot
      ? botInput(car, traffic, DT, state.aiField ? state.difficulty : undefined)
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
    if (!pitWork(car, traffic, DT)) step(car, input, DT)
    if (qualifying && (car.off || car.inPits)) car.invalid = true
    // Network inputs are latched between packets. A paddle press is an
    // edge, unlike a pedal position, and must never repeat on its own.
    if (input.shift) input.shift = 0
    const line = car.lap * LENGTH
    if (car.s >= line) {
      const t = before >= line ? time - DT : time - (DT * (car.s - line)) / (car.s - before)
      if (car.lap) {
        car.last = t - car.split
        if (qualifying) {
          car.last = Math.round(car.last * 1000) / 1000
          car.finish = t
          car.v = 0
          continue
        }
        if (!car.invalid) car.best = Math.min(car.best || Infinity, car.last)
      }
      if (!qualifying) car.invalid = false
      car.split = t
      if (car.lap === state.laps) {
        car.finish = t
        car.v = 0
        if (!car.bot && !state.firstHuman) state.firstHuman = t
      } else car.lap++
    }
  }
  if (qualifying) {
    if (time >= SESSION_SECONDS || state.cars.every((c) => c.finish)) {
      state.cars = field(qualifiedEntries(state.cars), false)
      state.phase = 'lineup'
      state.tick = 0
    }
    return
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
