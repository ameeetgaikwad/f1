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

test('a possible local impact cannot rewind an unrelated opponent', () => {
  const view = (d) => {
    const h = controlHistory()
    const r = race([entry('driver'), entry('guest')], 1)
    r.tick = 120
    Object.assign(r.cars[0], { start: 'away', d, v: 51, hdg: 0.35, heldFor: 1, inputId: h.record(input, 0) })
    Object.assign(r.cars[1], { start: 'away', v: 40 })
    const packet = structuredClone(r)
    present(r, r.cars[0], packet, h, 132, 92, DT, input)
    assert.equal(r.cars[0].hits, 0)
    assert.deepEqual(r.cars[0].damage, packet.cars[0].damage)
    return r.cars[1]
  }
  assert.deepEqual(view(11.3), view(0))
})

test('a delayed acknowledgement shortens travel without delaying steering, neutral or paddles', () => {
  const h = controlHistory()
  const id = h.record(input, 0)
  const first = roll({ inputId: id, heldFor: 1 })
  h.replay(first, 40, 0, 1, 40)
  const secondId = h.record({ ...input, steer: 0.8 }, 35)
  h.record({ ...input, steer: -0.9, shift: 1 }, 70)
  h.record({}, 130)
  const car = roll({ inputId: secondId, heldFor: 1, throttle: 0.75 })
  const original = structuredClone(car)
  const full = h.replay(car, 180, 0.02)
  const current = h.replay(car, 180, 0.02, 7, 160)
  assert.ok(current.seconds < full.seconds && current.pose.s < full.pose.s)
  assert.ok(Math.abs(current.seconds - (0.18 - 7 * DT)) < 1e-6)
  assert.ok(current.pose.steer < 0 && current.pose.throttle < 0.2)
  assert.equal(current.pose.gear, 2)
  for (const key of ['steer', 'throttle', 'v', 'yaw', 'slip', 'gear', 'shiftTime', 'wheelSlip'])
    assert.deepEqual(current.pose[key], full.pose[key], key)
  assert.deepEqual(h.replay(car, 180, 0.02, 7, 160), current)
  assert.deepEqual(car, original)
})

test('old paddles, evicted samples and pre-rebind acknowledgements cannot drive a new car', () => {
  const h = controlHistory()
  const first = roll({ inputId: h.record(input, 0), heldFor: 1 })
  h.record({ ...input, shift: 1 }, 20)
  h.record({}, 40)
  const late = h.replay(first, 300, 0.18)
  assert.equal(late.seconds, 0.23)
  assert.equal(late.pose.gear, 1)
  assert.equal(late.pose.throttle, 0)
  h.clear()
  const rebound = roll({ inputId: h.record({}, 320), heldFor: 1 })
  assert.equal(h.replay(first, 400, 0.08).pose, first)
  assert.equal(h.replay(rebound, 400, 0.08).pose.throttle, 0)
  for (let n = 1; n <= 36; n++) h.record(input, 320 + n * 34)
  assert.equal(h.replay(rebound, 1600, 0.1).pose, rebound)
})

test('an expired snapshot freezes motion through input eviction and a fresh packet resumes it', () => {
  const h = controlHistory()
  const r = structuredClone(race([entry('driver'), entry('guest')], 1))
  for (const c of r.cars) Object.assign(c, { start: 'away', v: 35 })
  r.tick = 90
  r.cars[0].inputId = h.record(input, 0)
  const packet = structuredClone(r)
  const original = structuredClone(packet)
  for (const car of packet.cars) {
    for (const array of [car.damage, car.tyreWear, car.surfaceHeat, car.wheelSlip]) Object.freeze(array)
    Object.freeze(car)
  }
  for (let i = 1; i <= 13; i++) present(r, r.cars[0], packet, h, i * DT * 1000, 0, DT, input)
  const last = structuredClone(r)
  assert.ok(r.cars.every((c, i) => c.s > packet.cars[i].s && c.s < packet.cars[i].s + 9))
  for (let n = 0; n < 40; n++) {
    const now = 245 + n * 34
    h.record({ steer: 1, shift: 1 }, now)
    present(r, r.cars[0], packet, h, now, 0, 0.034, input)
  }
  assert.deepEqual(r, last)
  assert.deepEqual(packet, original)
  const next = structuredClone(packet)
  next.tick += 98
  for (const c of next.cars) c.s += 57
  present(r, r.cars[0], next, h, 1660, 1650, DT, input)
  assert.deepEqual(r.cars, next.cars)
})

test('contact, recovery, a missing qualifier and classification take precedence over predicted motion', () => {
  const h = controlHistory()
  const r = race([entry('driver'), entry('guest')], 1)
  r.tick = 120
  for (const c of r.cars) Object.assign(c, { start: 'away', v: 40 })
  r.cars[0].inputId = h.record(input, 0)
  const packet = structuredClone(r)
  packet.cars[0].damage[0] = 0.65
  Object.assign(packet.cars[1], { hits: 1, impact: 0.55, s: -10, penalty: 5 })
  present(r, r.cars[0], packet, h, 52, 50, DT, input)
  assert.deepEqual(r.cars, packet.cars)
  const recovery = structuredClone(packet)
  Object.assign(recovery.cars[0], { ghost: 1.6, invalid: true, v: 0, d: 3.3 })
  Object.assign(recovery.cars[1], { absent: true, impact: 0 })
  present(r, r.cars[0], recovery, h, 103, 100, DT, input)
  assert.deepEqual(r.cars, recovery.cars)
  const finish = structuredClone(recovery)
  delete finish.cars[1].absent
  for (const c of finish.cars) Object.assign(c, { finish: 120 + c.i, best: 117, v: 0 })
  present(r, r.cars[0], finish, h, 165, 150, DT, input)
  assert.deepEqual(r.cars, finish.cars)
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
