import test from 'node:test'
import assert from 'node:assert/strict'
import { LENGTH, locate, sample } from '../../src/circuit/track.js'
import { cars } from '../../src/trackday/roster.js'
import { DT, order, play, race } from '../../src/trackday/race.js'
import { driver } from '../support/trackday-driver.js'

const players = cars.map(({ id }, i) => ({ id: 'seat' + i, carId: id, name: 'Driver ' + i }))
const solo = (carId, settings) => race([{ id: 'solo', carId, name: 'Solo' }], settings)
const roundTrip = (state) => JSON.parse(JSON.stringify(state))

test('fresh grids, clean plates, held controls, reset pulses and a common stationary GO', () => {
  assert.equal(DT, 1 / 60)
  const entries = [
    { id: 'a', carId: 'venue', name: '   Sky  Lane ' },
    { id: 'b', carId: 'venue' },
  ]
  const state = race(entries)
  const [a, b] = state.cars
  assert.equal(state.phase, 'race')
  assert.equal(state.performance, 'equal')
  assert.equal(state.laps, 1)
  assert.equal(state.tick, -180)
  assert.equal(a.name, 'Sky Lane')
  assert.equal(b.name, 'Driver')
  assert.ok(b.s < a.s && a.s < 0)
  assert.throws(() => solo('__proto__'), RangeError)
  const grid = roundTrip(state)
  const inputs = { a: { gas: 1, steer: 1, reset: true, headlights: true }, b: { brake: 1 } }
  for (let i = 0; i < 180; i++) play(state, inputs)
  assert.equal(state.tick, 0)
  assert.equal(inputs.a.reset, false)
  assert.equal(a.headlights, true)
  assert.equal(a.s, grid.cars[0].s)
  assert.equal(a.v, 0)
  assert.equal(a.lap, 0)
  play(state, inputs)
  assert.ok(a.v > 0 && a.steer > 0 && a.s > grid.cars[0].s)
  assert.equal(b.v, 0)
  assert.equal(b.brake, 1)
  assert.equal(b.headlights, false)
  play(state, { a: { steer: Infinity, gas: NaN, brake: '1' } })
  assert.equal(a.throttle, 0)
  assert.equal(a.steer, 0)
  assert.equal(a.brake, 0)
  assert.equal(a.headlights, false)
  assert.equal(b.brake, 0)
  assert.deepEqual(roundTrip(state), state)
  assert.deepEqual(race(entries), grid)
})

// No direct state writes. Only choose controls every 100 ms. Check actual
// world travel as well as unwrapped distance, including the timing seam.
function runLaps(state, laps, keys = false) {
  const c = state.cars[0]
  const times = []
  let controls,
    distance = 0,
    start = 0
  let p = locate(c.s, c.d)
  for (let i = 0; i < (300 * laps) / DT && times.length < laps; i++) {
    if (i % 6 === 0) {
      const input = driver(c)
      if (keys) {
        const turn = Math.abs(input.steer) > 0.32 * Math.abs(c.steer) + 0.025
        input.steer = turn ? Math.sign(input.steer) : 0
      }
      controls = { solo: input }
    }
    const before = c.s
    play(state, controls)
    const q = locate(c.s, c.d)
    const travel = Math.hypot(p.x - q.x, p.z - q.z)
    assert.ok(travel < 1 && c.s >= before && c.s - before < 1)
    assert.ok(Math.abs(c.d) < q.width)
    assert.ok(Number.isInteger(c.gear) && c.gear >= 1 && c.gear <= 7 && c.rpm >= 850 && c.rpm <= 6600)
    distance += travel
    p = q
    if (before < 0 && c.s >= 0) {
      assert.equal(c.lap, 1)
      assert.ok(c.split > 0 && !c.finish && !state.done && !c.last && !c.best)
      start = c.split
    }
    if (c.s >= (times.length + 1) * LENGTH) {
      assert.ok(start && c.last > 150 && c.last < 300)
      times.push(c.last)
      assert.equal(c.best, Math.min(...times))
      const crossed = c.finish || c.split
      assert.ok(Math.abs(crossed - start - c.last) < 1e-8)
      assert.ok(crossed <= state.tick * DT && crossed > (state.tick - 1) * DT)
      start = crossed
    }
    assert.equal(state.done, state.phase === 'race' && times.length === laps)
  }
  assert.equal(times.length, laps)
  assert.ok(distance > 0.98 * laps * LENGTH && distance < 1.02 * laps * LENGTH)
  assert.deepEqual(roundTrip(state), state)
  return times
}

test('each stock model repeats a full 60 Hz lap and restart exactly', (t) => {
  for (const { id } of cars) {
    const state = solo(id, { performance: 'stock' })
    const [lap] = runLaps(state, 1)
    assert.ok(state.cars[0].finish > lap)
    const again = solo(id, { performance: 'stock' })
    assert.deepEqual(runLaps(again, 1), [lap])
    assert.deepEqual(again, state)
    play(state, { solo: { reset: true } })
    assert.deepEqual(state, again)
    t.diagnostic(`${id} lap ${lap.toFixed(3)} s, flag ${state.cars[0].finish.toFixed(3)} s`)
  }
})

test('practice starts immediately and keeps timing, digital keys finish three laps and analog finishes five', () => {
  const practice = solo('i20', { laps: 0 })
  assert.equal(practice.tick, 0)
  assert.equal(practice.phase, 'practice')
  runLaps(practice, 2)
  assert.equal(practice.cars[0].lap, 3)
  assert.equal(practice.cars[0].finish, 0)
  assert.equal(practice.done, false)
  for (const laps of [3, 5]) {
    const state = solo('vitara', { laps, performance: 'stock' })
    runLaps(state, laps, laps === 3)
    assert.equal(state.cars[0].lap, laps)
    assert.ok(state.cars[0].finish)
  }
})

test('a live stock field with four different lines classifies by crossing time, independent of grid order', (t) => {
  const state = race(players, { performance: 'stock' })
  let replay = roundTrip(state)
  const lanes = [-4.5, 4.5, -1.5, 1.5]
  const controls = {}
  for (let i = 0; i < 300 / DT && !state.done; i++) {
    if (i % 6 === 0) {
      state.cars.forEach((car, j) => {
        controls[car.id] = driver(car, lanes[j])
      })
    }
    play(state, controls)
    play(replay, controls)
    if (i % 3 === 0) replay = roundTrip(replay)
    for (const car of state.cars) assert.ok(Math.abs(car.d) < sample(car.s).width)
  }
  assert.ok(state.done)
  assert.deepEqual(replay, state)
  const result = roundTrip(state).cars.sort(order)
  assert.deepEqual(
    result.map((c) => c.carId),
    ['venue', 'vitara', 'i20', 'xcent'],
  )
  for (let i = 0; i < result.length; i++) {
    const c = result[i]
    assert.ok(c.finish > (result[i - 1]?.finish || 0) && c.s >= LENGTH && !c.dnf)
    t.diagnostic(`${i + 1}. ${c.carId} ${c.finish.toFixed(3)} s`)
  }
})

test('a backwards crossing, recross or recovery cannot skip the rest of the lap', () => {
  const state = solo('i20', { laps: 0 })
  const c = state.cars[0]
  while (!c.lap && state.tick < 300) play(state, { solo: { gas: 1 } })
  const split = c.split
  assert.ok(split > 0)
  c.hdg = Math.PI
  for (let i = 0; i < 30; i++) play(state)
  assert.ok(c.s < 0)
  const before = c.s
  const inputs = { solo: { gas: 1, reset: true, headlights: true } }
  play(state, inputs)
  assert.equal(c.s, before)
  assert.equal(c.hdg, 0)
  assert.equal(c.v, 0)
  assert.ok(c.headlights && c.ghost && !inputs.solo.reset)
  for (let i = 0; i < 120; i++) play(state, inputs)
  assert.ok(c.s > 0 && !c.ghost)
  assert.equal(c.lap, 1)
  assert.equal(c.split, split)
  assert.equal(c.best, 0)
  assert.equal(c.last, 0)
})

test('server departures, same-tick finishes and time limits give a frozen classification', () => {
  const state = race(players)
  const [a, b, c, d] = state.cars
  state.tick = 12000
  Object.assign(a, { lap: 1, split: 2, s: LENGTH - 0.2, v: 20 })
  Object.assign(b, { lap: 1, split: 2, s: LENGTH - 0.1, v: 20 })
  Object.assign(c, { s: 100, dnf: true, v: 10 })
  play(state, { [c.id]: { gas: 1 } })
  assert.ok(b.finish > 200 && b.finish < a.finish && a.finish < 200 + DT)
  assert.ok(!state.done && !c.finish && !c.v && c.s === 100)
  assert.deepEqual(state.cars.toSorted(order), [b, a, d, c])
  for (let i = 0; i < 180 / DT; i++) play(state)
  assert.ok(state.done && d.dnf && !d.finish)
  assert.deepEqual(state.cars.toSorted(order), [b, a, c, d])
  const final = roundTrip(state)
  play(state)
  assert.deepEqual(state, final)
  const grid = race(players)
  for (const car of grid.cars) car.dnf = true
  play(grid)
  assert.ok(grid.done)
  const idle = solo('venue')
  for (let i = 0; i < 603 / DT; i++) play(idle)
  assert.ok(idle.done && idle.cars[0].dnf && !idle.cars[0].finish)
})

test('crossings on either side of the fractional flag cutoff in the same tick classify separately', () => {
  const state = race(players.slice(0, 3))
  const [winner, early, late] = state.cars
  state.tick = 380 * 60
  winner.finish = 200.008
  Object.assign(early, { lap: 1, split: 2, s: LENGTH - 0.05, v: 20 })
  Object.assign(late, { lap: 1, split: 2, s: LENGTH - 0.25, v: 20 })
  play(state)
  assert.ok(state.done && early.finish > 380 && early.finish < 380.008 && !early.dnf)
  assert.ok(late.s > LENGTH && late.dnf && !late.finish && !late.last && !late.best)
})
