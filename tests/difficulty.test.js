import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultDifficulty, validDifficulty } from '../src/difficulty.js'
import { entry, grid } from '../src/roster.js'
import { DT, play, race } from '../src/race.js'
import { botInput, makeCar } from '../src/sim.js'
import { LENGTH } from '../src/track.js'

const levels = ['beginner', 'intermediate', 'hard']

test('only exact level names are accepted and omitted script arguments keep the old pace', () => {
  assert.equal(defaultDifficulty, 'intermediate')
  for (const level of levels) assert.equal(validDifficulty(level), level)
  const car = { ...makeCar(1), s: 219, v: 61 }
  const input = (level) => botInput(car, [car], DT, level)
  assert.equal(race([], 1).difficulty, 'hard')
  assert.deepEqual(botInput(car, [car], DT), input('hard'))
  for (const bad of ['constructor', '__proto__', 'HARD', 'easy', '', true, null, 0, {}, ['hard']]) {
    assert.equal(validDifficulty(bad), 'intermediate')
    assert.equal(race([], 1, { difficulty: bad }).difficulty, 'intermediate')
    assert.deepEqual(input(bad), input('intermediate'))
  }
  assert.ok(input('beginner').brake > input('intermediate').brake)
  assert.ok(input('intermediate').brake > input('hard').brake)
})

test('player position outside local traffic never changes AI commands', () => {
  const bot = { ...makeCar(1), s: 219, v: 61 }
  for (const level of levels) {
    const clear = botInput(bot, [bot], DT, level)
    for (const gap of [-2000, -150, 150, 2000]) {
      const player = { ...makeCar(0), s: bot.s + gap, v: 35 }
      assert.deepEqual(botInput(bot, [bot, player], DT, level), clear)
    }
  }
})

// Run an isolated reference driver through the normal pedals and timing
// line. No other car, tow, changing grid position or standing start delay.
function reference(difficulty) {
  // Feed the chosen AI's commands through an unassisted seat so a second
  // steering or braking pass cannot change the measured AI pace.
  const r = race([entry('reference', { driver: 2 })], 3)
  const [car] = r.cars
  const times = []
  let firstBrake = 0
  while (!r.done && r.tick < 540 / DT) {
    const lap = car.lap
    const control = botInput(car, r.cars, DT, difficulty)
    play(r, { reference: r.tick < 0 ? { clutch: true } : control })
    if (!firstBrake && car.brake > 0.05) firstBrake = car.s
    if (lap && (car.lap !== lap || car.finish)) times.push(car.last)
    assert.ok(!car.invalid && !car.off && !car.repair)
  }
  assert.ok(r.done && car.finish && car.s >= 3 * LENGTH)
  assert.equal(car.hits, 0)
  assert.equal(car.penalty, 0)
  assert.equal(times.length, 3)
  assert.equal(car.best, Math.min(...times))
  return { times, firstBrake }
}

test('the same driver brakes earlier and completes measurably slower valid laps on easier levels', (t) => {
  const runs = levels.map(reference)
  assert.deepEqual(runs[2], reference())
  for (const [i, { times, firstBrake }] of runs.entries()) {
    t.diagnostic(
      `${levels[i]} · first brake at ${firstBrake.toFixed(1)} m · laps ${times.map((s) => s.toFixed(3)).join(', ')} s`,
    )
    if (!i) continue
    assert.ok(firstBrake > runs[i - 1].firstBrake + 8)
    for (const [lap, time] of times.entries()) assert.ok(time + 5 < runs[i - 1].times[lap])
  }
})

test('seven AI drivers pass a late starter and finish five valid laps at every level', (t) => {
  const races = levels.map((difficulty) => {
    const r = race(grid([entry('player')], true), 5, { difficulty })
    const [player, ...bots] = r.cars
    // Give the field space to finish before the last human takes the flag.
    while (!r.done && r.tick < 900 / DT) {
      const active = r.cars.filter((c) => !c.finish)
      play(r, { player: r.tick < 12 / DT ? { clutch: true } : botInput(player, active, DT, difficulty) })
      assert.ok(r.cars.every((c) => !c.invalid && !c.repair && !c.wrecked))
    }
    assert.ok(r.done && r.cars.every((c) => c.finish && c.best && c.s >= 5 * LENGTH && !c.penalty))
    assert.equal(bots.length, 7)
    const times = bots.map((c) => c.finish)
    assert.ok(Math.max(...times) - Math.min(...times) > 5)
    assert.notDeepEqual(
      times,
      times.toSorted((a, b) => a - b),
    )
    t.diagnostic(
      `${difficulty} · AI finishes by grid position ${times.map((s) => s.toFixed(3)).join(', ')} s`,
    )
    return times
  })
  for (let i = 0; i < 7; i++) {
    assert.ok(races[0][i] > races[1][i] + 20)
    assert.ok(races[1][i] > races[2][i] + 20)
  }
})

test('only Beginner changes human handling, keeping false starts, manual shifts and brakes intact', () => {
  function drive(difficulty, laps) {
    const entries = [entry('auto'), entry('manual', { driver: 1, manual: true })]
    if (Number.isFinite(laps)) entries.push(entry('lost', { driver: 2 }))
    const r = race(entries, laps, { difficulty })
    if (r.cars[2]) r.cars[2].bot = true
    const gas = { steer: 0, gas: 1, brake: 0 }
    while (r.tick < 0) play(r, { auto: gas, manual: { clutch: true } })
    const observations = []
    for (let i = 0; i < 660; i++) {
      play(r, {
        auto: i || !Number.isFinite(laps) ? gas : { ...gas, clutch: true },
        manual: i < 180 ? { ...gas, shift: i === 110 ? 1 : 0 } : { steer: 0, gas: 0, brake: 1 },
      })
      if ([0, 160, 250, 659].includes(i)) observations.push(structuredClone(r.cars))
    }
    assert.equal(r.cars[0].penalty, 0)
    assert.equal(r.cars[0].damage.some(Boolean), difficulty !== 'beginner')
    assert.equal(observations[1][1].gear, 2)
    assert.ok(observations[2][1].brake > 0.9)
    return observations
  }
  for (const laps of [Infinity, 1]) {
    const baseline = drive(undefined, laps)
    for (const level of ['intermediate', 'hard']) assert.deepEqual(drive(level, laps), baseline)
    const assisted = drive('beginner', laps)
    assert.ok(assisted.at(-1)[0].s > 340 && !assisted.at(-1)[0].off)
    assert.equal(assisted[2][1].lockup, 0)
  }
})
