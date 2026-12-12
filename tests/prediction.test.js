import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controlHistory, present } from '../src/prediction.js'
import { race, DT } from '../src/race.js'
import { step } from '../src/sim.js'
import { entry } from '../src/roster.js'
import { guidance } from '../src/guidance.js'
import { LENGTH } from '../src/track.js'
const roll = (values = {}) =>
  Object.assign(
    race([entry('driver', { manual: true })], 1).cars[0],
    { start: 'away', s: 0, d: 0, v: 28 },
    values,
  )
const input = { gas: 0.75, steer: 0, brake: 0 }
test('unacknowledged inputs at 100 ms latency preserve their time and each paddle press exactly once', () => {
  const history = controlHistory(),
    car = roll()
  car.inputId = history.record(input, 0)
  step(car, input, DT)
  car.heldFor = 1
  const applied = structuredClone(car)
  const shift = { ...input, steer: -0.5, shift: 1 }
  const coast = { ...input, gas: 0 }
  const nextId = history.record(shift, 2 * DT * 1000)
  history.record(coast, 4 * DT * 1000)
  const first = history.replay(car, 7 * DT * 1000, 0)
  const second = history.replay(car, 7 * DT * 1000, 0)
  assert.ok(Math.abs(first.seconds - 0.1) < 1e-6)
  assert.deepEqual(first, second)
  assert.deepEqual(car, applied)
  const truth = { ...car }
  step(truth, input, DT)
  step(truth, shift, DT)
  const confirmed = { ...truth, inputId: nextId, heldFor: 1 }
  step(truth, { ...shift, shift: 0 }, DT)
  for (let i = 0; i < 3; i++) step(truth, coast, DT)
  const after = history.replay(confirmed, 7 * DT * 1000, 0)
  for (const state of [first.pose, after.pose]) {
    assert.equal(state.gear, 2)
    for (const k of ['s', 'd', 'hdg', 'shiftTime', 'v', 'steer'])
      assert.ok(Math.abs(state[k] - truth[k]) < 1e-6, k)
  }
  history.clear()
  assert.equal(history.replay(car, 300, 0.06).pose, car)
})
test('prediction holds lights, penalties and repairs until confirmation, and cannot mutate authoritative snapshots', () => {
  const h = controlHistory()
  const inputId = h.record(input, 10)
  const r = race([entry('driver'), entry('guest')], 1)
  const packet = structuredClone(r)
  packet.tick = -1
  Object.assign(packet.cars[0], { inputId, heldFor: 1, start: 'lift', penalty: 5 })
  const original = structuredClone(packet)
  for (let i = 0; i < 40; i++) present(r, r.cars[0], packet, h, 124 + 16 * i, 103, DT, input)
  assert.equal(r.tick, -1)
  assert.equal(r.cars[0].s, -5)
  assert.equal(r.cars[0].penalty, 5)
  assert.deepEqual(packet, original)
  packet.tick = 60
  Object.assign(packet.cars[0], { start: 'away', repair: 2, invalid: true, s: 300, v: 0 })
  present(r, r.cars[0], packet, h, 1020, 970, DT, input)
  assert.equal(r.cars[0].s, 300)
  assert.equal(r.cars[0].repair, 2)
  assert.equal(r.cars[0].v, 0)
  assert.equal(r.cars[0].invalid, true)
})
test('a projected barrier contact does not invent damage or a jump in position', () => {
  const h = controlHistory()
  const c = roll({ d: 11.3, v: 51, hdg: 0.35, heldFor: 1, inputId: h.record(input, 0) })
  const ahead = h.replay(c, 132, 0.04)
  assert.equal(ahead.pose.hits, 0)
  assert.equal(ahead.pose.wrecked, false)
  assert.equal(Math.max(...ahead.pose.damage), 0)
  assert.equal(ahead.pose.s, c.s)
})
test('brake advice covers the pit straight, releases after the apex and accounts for damage', () => {
  assert.equal(guidance(roll({ s: -5 })).turn.n, 1)
  assert.equal(guidance(roll({ s: LENGTH - 210 })).turn.n, 1)
  assert.equal(guidance(roll({ s: 241, v: 69 })).brake, true)
  assert.equal(guidance(roll({ s: 394, v: 10 })).turn.n, 2)
  assert.equal(guidance(roll({ s: 394, v: 10 })).brake, false)
  const healthy = roll({ s: 4580, v: 78 })
  const target = guidance(healthy)
  assert.equal(target.turn.n, 15)
  healthy.damage[0] = 1
  assert.ok(guidance(healthy).target < target.target)
  assert.ok(guidance(roll({ s: 4710, v: 85 })).brake)
})
