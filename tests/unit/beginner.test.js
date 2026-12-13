import test from 'node:test'
import assert from 'node:assert/strict'
import { DT, neutral, play, race } from '../../src/race/race.js'
import { entry, grid } from '../../src/race/roster.js'
import { LENGTH, TURNS, sample } from '../../src/circuit/track.js'
import { ENTRY, EXIT, boxDistance } from '../../src/circuit/pitlane.js'
import { controlHistory, present } from '../../src/net/prediction.js'
import { wheelSurface } from '../../src/sim/sim.js'

const power = Object.freeze({ gas: 1, brake: 0, steer: 0 })
const beginner = { difficulty: 'beginner' }
function practice(values = {}, difficulty = 'beginner') {
  const r = race([entry('you')], Infinity, { difficulty })
  Object.assign(r.cars[0], values)
  return r
}

test('a parked car waits for input and a held throttle command survives a brake intervention', () => {
  const r = practice()
  const [c] = r.cars
  for (let i = 0; i < 60; i++) play(r, {})
  assert.ok(!c.steer && !c.throttle && !c.brake && !c.v)
  const held = Object.freeze({ gas: 1 })
  let slowed = false
  while (c.s <= TURNS[1].end && r.tick < 30 / DT) {
    play(r, { you: held })
    slowed ||= c.autoBrake && c.throttle < 0.1
  }
  assert.ok(slowed && c.s > TURNS[1].end && c.throttle > 0.1)
})

test('holding only the accelerator brakes before Turn 1 and drives a clean lap in every setup', (t) => {
  for (const setup of [0, 1, 2]) {
    const r = practice({ setup })
    const [c] = r.cars
    let braking, right, left
    while (!c.last && r.tick < 160 / DT) {
      play(r, { you: power })
      if (c.autoBrake && c.brake > 0.1) braking ??= c.s
      if (c.s > TURNS[0].s && c.s < TURNS[0].end && c.steer > 0.01) right = true
      if (c.s > TURNS[1].s && c.s < TURNS[1].end && c.steer < -0.01) left = true
      assert.ok(!c.off && !c.hits && !c.lockup && !c.spin && !c.inPits)
    }
    assert.ok(braking > 100 && braking < TURNS[0].s && right && left)
    assert.ok(c.best === c.last && c.best > 0 && c.s >= LENGTH)
    t.diagnostic(`Setup ${setup}, first brake ${braking.toFixed(1)} m, clean lap ${c.best.toFixed(3)} s`)
  }
})

test('the solo grid allows a late launch and missed braking points in traffic', () => {
  const seats = grid([entry('you')], true)
  seats.splice(3, 0, seats.shift())
  const r = race(seats, 1, beginner)
  const c = r.cars[3]
  // A late launch still needs one clutch cycle before the car moves.
  while (!r.done && r.tick < 180 / DT)
    play(r, r.tick < 30 ? {} : { you: r.tick < 36 ? { ...power, clutch: true } : power })
  assert.ok(r.done && c.finish && c.best && !c.invalid && !c.repair && !c.penalty && !c.hits)
})

test('human-only qualifying gives equal inputs equal times, then resets for a fresh assisted start', () => {
  const r = race([entry('you'), entry('guest', { driver: 1 })], 1, { ...beginner, qualifying: true })
  const controls = { you: power, guest: power }
  while (r.phase === 'qualifying' && r.tick < 180 / DT) play(r, controls)
  assert.equal(r.phase, 'lineup')
  assert.equal(r.aiField, false)
  const [you, guest] = r.cars
  assert.ok(you.qualifying.time > 0 && !you.qualifying.invalid)
  assert.deepEqual(guest.qualifying, you.qualifying)
  while (r.phase === 'lineup') play(r, controls)
  while (r.tick < 20) play(r, {})
  for (const c of r.cars) assert.ok(!c.v && !c.throttle && !c.penalty && c.start === 'grid')
  // Both drivers complete one clutch cycle after GO, then hold only the gas.
  const launch = { ...power, clutch: true }
  for (let i = 0; i < 6; i++) play(r, { you: launch, guest: launch })
  const braked = new Set()
  while (r.tick < 30 / DT) {
    play(r, controls)
    for (const c of r.cars) if (c.autoBrake && c.s < TURNS[0].s) braked.add(c.id)
  }
  assert.equal(braked.size, 2)
  for (const c of r.cars) assert.ok(c.s > TURNS[1].end && !c.off && !c.invalid && !c.hits)
})

test('a short key tap settles, and partial stick and trigger inputs remain proportional', () => {
  const drive = (steer, gas, ticks) => {
    const r = practice({ s: -240, v: 45, d: 0 })
    const [c] = r.cars
    for (let i = 0; i < ticks; i++) play(r, { you: { ...power, steer, gas } })
    assert.ok(c.throttle <= gas)
    return r
  }
  const partial = drive(0.4, 0.5, 35).cars[0]
  const full = drive(1, 1, 35).cars[0]
  assert.ok(partial.d > 0.3 && partial.d < full.d && partial.v < full.v)
  assert.ok(drive(-1, 1, 35).cars[0].d < -1)
  const r = drive(1, 1, 12)
  const [c] = r.cars
  for (let i = 0; i < 150; i++) play(r, { you: neutral })
  assert.ok(Math.abs(c.d) < 0.5 && Math.abs(c.hdg) < 0.02 && !c.hits)
  assert.ok(c.throttle < 0.001 && c.v < 45)
})

test('full brake overrides a held accelerator and stops without locking the wheels', (t) => {
  function stop(difficulty) {
    const r = practice({ v: 50, s: 0, d: 0 }, difficulty)
    const [c] = r.cars
    let lock = 0
    while (c.v && r.tick < 6 / DT) {
      play(r, { you: { ...power, gas: difficulty === 'beginner' ? 1 : 0, brake: 1 } })
      lock = Math.max(lock, c.lockup)
      assert.ok(!c.throttle && !c.autoBrake)
    }
    assert.equal(c.v, 0)
    return { distance: c.s, lock }
  }
  const assisted = stop('beginner')
  const manual = stop('intermediate')
  assert.ok(!assisted.lock && manual.lock > 0.9)
  assert.ok(assisted.distance < manual.distance - 5)
  t.diagnostic(
    `180 km/h stop, assisted ${assisted.distance.toFixed(1)} m, unassisted ${manual.distance.toFixed(1)} m`,
  )
})

test('full power and a steering reversal on grass rejoin without a spin or erasing track limits', () => {
  const r = practice({ s: 365, d: 14.5, v: 52 / 3.6, hdg: -0.08, lap: 1 })
  const [c] = r.cars
  assert.equal(wheelSurface(c, 2), 'grass')
  for (let i = 0; i < 180; i++) {
    play(r, { you: { ...power, steer: i < 12 ? -1 : i < 24 ? 1 : 0 } })
    assert.ok(!c.spin && !c.hits && Math.abs(c.slip) < 0.12)
  }
  assert.ok(!c.off && Math.abs(c.d) < sample(c.s).width && c.invalid)
})

test('traction control limits sideslip during a full-throttle turn in first gear', () => {
  function turn(difficulty) {
    const r = practice({ s: 365, d: 0, v: 52 / 3.6 }, difficulty)
    const [c] = r.cars
    let peak = 0
    for (let i = 0; i < 60; i++) {
      play(r, { you: { ...power, steer: 1 } })
      peak = Math.max(peak, Math.abs(c.slip))
    }
    return peak
  }
  assert.ok(turn('hard') > 0.3)
  assert.ok(turn('intermediate') < 0.1)
  assert.ok(turn('beginner') < 0.1)
})

test('replaying held throttle predicts the same corner braking without rewriting the packet', () => {
  const history = controlHistory()
  const inputId = history.record(power, 0)
  const r = practice({ s: 226, d: -3, v: 65, inputId, heldFor: 1 })
  const packet = structuredClone(r)
  const truth = structuredClone(r)
  for (let i = 0; i < 6; i++) play(truth, { you: power })
  present(r, r.cars[0], packet, history, 7000 * DT, 1000 * DT, 6 * DT, power)
  assert.ok(r.cars[0].autoBrake && r.cars[0].brake > 0.1)
  for (const key of ['s', 'd', 'hdg', 'v', 'brake', 'steer', 'throttle'])
    assert.ok(Math.abs(truth.cars[0][key] - r.cars[0][key]) < 1e-6, key)
  assert.deepEqual(packet, practice({ s: 226, d: -3, v: 65, inputId, heldFor: 1 }))
})

test('Intermediate and Hard replay keep manual control and the original car fields', () => {
  for (const level of ['intermediate', 'hard']) {
    const history = controlHistory()
    const inputId = history.record(power, 0)
    const r = practice({ s: 226, d: -3, v: 65, inputId, heldFor: 1 }, level)
    const packet = structuredClone(r)
    const [c] = r.cars
    present(r, c, packet, history, 7000 * DT, 1000 * DT, 6 * DT, power)
    assert.ok(c.s > packet.cars[0].s)
    assert.equal(c.brake, 0)
    assert.equal(c.steer, 0)
    assert.ok(!Object.hasOwn(c, 'autoBrake'))
  }
})

test('150 ms of replay keeps the gap to moving traffic and still brakes for a slower car', () => {
  for (const speed of [65, 30]) {
    const history = controlHistory()
    const r = race([entry('lead'), entry('you')], 1, beginner)
    r.tick = 500
    for (const c of r.cars)
      Object.assign(c, { s: -350 - 11 * c.i, v: c.i ? 65 : speed, d: 0, start: 'away', throttle: 1 })
    const c = r.cars[1]
    Object.assign(c, { inputId: history.record(power, 0), heldFor: 1 })
    const packet = structuredClone(r)
    present(r, c, packet, history, 10000 * DT, 1000 * DT, 9 * DT, power)
    assert.equal(c.autoBrake, speed < 65)
    assert.equal(c.brake > 0.5, speed < 65)
    assert.equal(packet.cars[0].s, -350)
  }
})

test('holding right at pit entry still lets the driver steer and brake for their box', () => {
  const r = practice({ s: -800, v: 55, d: 0 })
  const [c] = r.cars
  let served = false
  while (c.s < EXIT && r.tick < 65 / DT) {
    const gap = boxDistance(c)
    const enter = c.s >= ENTRY && !c.inPits && !served
    const box = c.inPits && !c.pitServed && gap < 50
    const steer = enter || (box && c.d < 24) ? 1 : c.pitServed && c.d > 19 ? -1 : 0
    const brake = box && gap < 28 && c.v > 6 ? 1 : 0
    play(r, { you: { gas: 1, brake, steer } })
    served ||= c.pitServed
  }
  assert.ok(served && c.s >= EXIT && !c.inPits && !c.hits && !c.penalty)
})
