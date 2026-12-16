import test from 'node:test'
import assert from 'node:assert/strict'
import { LENGTH, sample, surfaceAt } from '../../src/circuit/track.js'
import { cars } from '../../src/trackday/roster.js'
import { DT, race, play } from '../../src/trackday/race.js'

const solo = (carId, performance = 'stock') => race([{ id: 'solo', carId }], { laps: 0, performance })
const gas = { solo: { gas: 1 } }

test('stock launches, steering, upshifts and 100 km/h stops use road-car limits', (t) => {
  const starts = [],
    turns = []
  for (const { id } of cars) {
    const state = solo(id)
    const c = state.cars[0]
    while (c.v * 3.6 < 100 && state.tick < 16 / DT) {
      const { rpm, gear } = c
      play(state, gas)
      if (c.gear > gear) assert.ok(rpm > 6000 && c.rpm < rpm)
    }
    const seconds = state.tick * DT
    starts.push(seconds)
    assert.ok(seconds > 8 && seconds < 16 && c.gear >= 3)
    const before = c.s
    for (let i = 0; i < 5 / DT; i++) play(state, { solo: { brake: 1 } })
    const metres = c.s - before
    assert.ok(metres > 35 && metres < 53)
    assert.equal(c.v, 0)
    assert.equal(c.gear, 1)
    assert.equal(c.rpm, 850)
    t.diagnostic(`${id} 0–100 km/h ${seconds.toFixed(2)} s, 100–0 ${metres.toFixed(1)} m`)

    c.v = 20
    for (let i = 0; i < 30; i++) play(state, { solo: { steer: 1 } })
    assert.ok(c.d > -2.65 && c.hdg > 0 && c.hdg < 0.23)
    turns.push(c.hdg)
  }
  assert.equal(new Set(starts).size, 4)
  assert.equal(new Set(turns).size, 4)
  assert.ok(Math.max(...starts) - Math.min(...starts) > 2)
  assert.ok(Math.max(...turns) > 1.08 * Math.min(...turns))
})

test('equal performance is invariant under every car choice, even during excursions and wall impacts', () => {
  const states = cars.map(({ id }) => solo(id, 'equal'))
  for (let i = 0; i < 1800; i++) {
    const controls = { solo: { gas: 1, steer: i > 1200 ? -1 : 0, brake: i > 1700 ? 1 : 0 } }
    for (const state of states) play(state, controls)
    const [first, ...others] = states.map(({ cars: [c] }) => ({ ...c, carId: null }))
    for (const other of others) assert.deepEqual(other, first)
  }
})

test('missing the first right runs wide, grass and gravel slow the car and full throttle still allows steering', () => {
  const state = solo('i20')
  const c = state.cars[0]
  for (let i = 0; i < 20 / DT && c.d >= -sample(c.s).width; i++) play(state, gas)
  assert.ok(c.d < -sample(c.s).width && c.hdg < 0 && c.s < 400)
  const speed = c.v
  for (let i = 0; i < 120; i++) {
    play(state, gas)
    const p = sample(c.s)
    assert.ok(c.d > -p.left && c.d < p.right)
  }
  assert.ok(c.v < speed * 0.5)

  const speeds = [0, -20, -44].map((d) => {
    const s = solo('venue')
    const car = s.cars[0]
    Object.assign(car, { s: 365, d, v: 25 })
    for (let i = 0; i < 15; i++) play(s)
    return car.v
  })
  assert.ok(speeds[0] > speeds[1] + 1 && speeds[1] > speeds[2] + 1)
  for (const { id } of cars) {
    const s = solo(id)
    const car = s.cars[0]
    Object.assign(car, { s: 365, d: -44 })
    assert.equal(surfaceAt(sample(car.s), car.d), 'gravel')
    for (let i = 0; i < 120; i++) play(s, { solo: { gas: 1, steer: 1 } })
    assert.ok(car.v > 3 && car.d > -43 && car.hdg > 0.4)
  }
})

function pair(performance = 'equal') {
  const state = race(
    [
      { id: 'lead', carId: 'vitara' },
      { id: 'trail', carId: 'i20' },
    ],
    { performance },
  )
  state.tick = 12000
  for (const c of state.cars) Object.assign(c, { s: LENGTH - 0.1, d: 0, lap: 1, split: 1 })
  return state
}

test('oriented bodies allow close passes, use the longer stock SUV and exchange speed without a free finish', () => {
  for (const performance of ['stock', 'equal']) {
    const state = pair(performance)
    const [a, b] = state.cars
    b.s -= 4.1
    play(state)
    const distance = performance === 'stock' ? 4.17 : 4.1
    assert.ok(Math.abs(a.s - b.s - distance) < 1e-6)
    b.s = a.s
    b.d = 1.8
    play(state)
    assert.equal(a.d, 0)
    b.d = 1.7
    play(state)
    assert.ok(Math.abs(b.d - a.d - 1.76) < 1e-6)
    b.d = 2.5
    b.hdg = Math.PI / 2
    play(state)
    assert.ok(b.d - a.d >= 2.879)
  }
  const state = pair()
  const [a, b] = state.cars
  b.s -= 4.1
  b.v = 20
  play(state)
  assert.ok(a.v > 9 && b.v < 10 && a.rpm > 3000)
  assert.ok(a.s === LENGTH - 0.1 && !a.finish && b.s <= a.s - 4)
  play(state)
  assert.ok(a.finish > 200 && !state.done)
})

test('lapped traffic meets across the seam, a reset stays clear and a DNF cannot push or block', () => {
  const state = pair()
  const [a, b] = state.cars
  Object.assign(a, { s: 0.1, d: 3.5 })
  Object.assign(b, { s: LENGTH - 4, d: 3.5, v: 30 })
  play(state)
  assert.ok(a.v > 10 && b.v < 20 && a.lap === 1 && !b.finish)
  Object.assign(a, { d: 11, hdg: Math.PI, v: 0 })
  const before = a.s
  play(state, { lead: { reset: true } })
  assert.ok(a.ghost && a.s === before && a.hdg === 0 && a.v === 0 && a.d < sample(a.s).width)
  assert.ok(b.v > 10)
  a.ghost = 0
  b.dnf = true
  const gap = a.s - b.s
  play(state)
  assert.equal(a.s - b.s, gap)
  assert.equal(a.v, 0)
})
