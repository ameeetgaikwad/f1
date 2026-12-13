import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DT, neutral, play, race, rolling } from '../../src/race/race.js'
import { entry, grid } from '../../src/race/roster.js'
import { lock, makeCar, step } from '../../src/sim/sim.js'
import { controlHistory, present } from '../../src/net/prediction.js'
import { BOX_X, FAST_LANE, PIT_IN, PIT_OUT, PIT_SPEED, occupied } from '../../src/circuit/pitlane.js'
import { cockpitPanel } from '../../src/ui/interface.js'
import { instruments } from '../../src/car/instruments.js'

const hard = { difficulty: 'hard' }
const power = { ...neutral, gas: 1 }
const brake = { ...neutral, brake: 1 }
function practice(props = {}) {
  const r = race([entry('you')], Infinity, hard)
  Object.assign(r.cars[0], props)
  return r
}

test('Hard requires manual gears for human seats only, through rolling qualifying and a fresh grid', () => {
  const seats = grid([entry('auto'), entry('manual', { driver: 1, manual: true })], true)
  const original = structuredClone(seats)
  const r = race(seats, 1, { ...hard, qualifying: true })
  assert.ok(r.cars.every((c) => c.manual === !c.bot && c.gear === 4))
  while (rolling(r)) play(r, { auto: { ...power, shift: 1 } })
  assert.equal(r.cars[0].gear, 4)
  for (const c of r.cars) c.finish = 100
  play(r, {})
  assert.equal(r.phase, 'lineup')
  assert.ok(r.cars.every((c) => c.manual === !c.bot && c.gear === 1))
  assert.deepEqual(seats, original)
  for (const difficulty of ['intermediate', 'beginner', 'hard']) {
    const [auto, manual] = race(seats, 1, { difficulty }).cars
    assert.equal(auto.manual, difficulty === 'hard')
    assert.ok(manual.manual)
  }
})

test('Hard holds the selected ratio through the limiter, braking and rest, with over-rev protection', () => {
  const r = practice()
  const [c] = r.cars
  let limited = false
  for (let i = 0; i < 300; i++) {
    play(r, { you: power })
    limited ||= c.limiter
    assert.equal(c.gear, 1)
  }
  assert.ok(limited && c.v > 32)
  play(r, { you: { ...power, shift: 1 } })
  for (let i = 0; i < 42; i++) play(r, { you: power })
  assert.ok(c.gear === 2 && c.v > 35)
  play(r, { you: { ...power, shift: -1 } })
  assert.equal(c.gear, 2)
  for (let i = 0; i < 240; i++) play(r, { you: brake })
  assert.equal(c.v, 0)
  assert.equal(c.gear, 2)
  play(r, { you: { ...neutral, shift: -1 } })
  assert.equal(c.gear, 1)
})

test('Hard leaves steering, throttle, wheelspin and brake lock-up to the driver at a corner', () => {
  const r = practice({ s: 225, v: 70, gear: 5 })
  const [c] = r.cars
  for (let i = 0; i < 30; i++) play(r, { you: power })
  assert.equal(c.steer, 0)
  assert.ok(!c.brake && !c.autoBrake && c.throttle > 0.99)
  for (const steer of [-1, 1]) {
    const turn = practice({ s: 365, d: 0, v: 52 / 3.6 })
    const [car] = turn.cars
    let spin = 0
    for (let i = 0; i < 60; i++) {
      const before = car.steer
      const target = steer * lock(car.v)
      play(turn, { you: { ...power, steer } })
      assert.ok(Math.abs(car.steer - (before + (target - before) * (1 - Math.exp(-8.1 * DT)))) < 1e-9)
      spin = Math.max(spin, car.spin)
    }
    assert.ok(spin > 0.6 && car.throttle > 0.99 && !car.brake)
  }
  const stop = practice({ s: 0, v: 50, gear: 3 })
  for (let i = 0; i < 45; i++) play(stop, { you: brake })
  assert.ok(stop.cars[0].brake > 0.99 && stop.cars[0].lockup > 0.5)
})

test('the Beginner stability correction never damps a Hard slide', () => {
  function slide(difficulty) {
    const c = { ...makeCar(0), s: 0, d: 0, v: 45, gear: 3, manual: true, yaw: 0.8, slip: 0.19 }
    step(c, neutral, DT, difficulty && { difficulty, cars: [c] })
    assert.equal(c.steer, 0)
    assert.equal(c.brake, 0)
    return { yaw: c.yaw, slip: c.slip }
  }
  const raw = slide()
  assert.deepEqual(slide('hard'), raw)
  assert.deepEqual(slide('intermediate'), raw)
  const assisted = slide('beginner')
  assert.ok(assisted.yaw < raw.yaw && assisted.slip < raw.slip)
})

test('only Hard humans lose the low-speed reduction in gravel resistance', () => {
  function drag(difficulty, bot, gas) {
    const [grass, gravel] = [-24, -36].map((d) => {
      const c = { ...makeCar(0), bot, s: 4000, d, v: 4, throttle: gas }
      step(c, { ...neutral, gas }, DT, { difficulty })
      return c.v
    })
    return grass - gravel
  }
  const coast = drag('hard', false, 0)
  assert.ok(coast > 0)
  assert.ok(Math.abs(drag('hard', false, 0.4) - coast) < 1e-9)
  assert.ok(drag('intermediate', false, 0.4) < coast)
  assert.equal(drag('hard', true, 0.4), drag('intermediate', false, 0.4))
})

test('Hard speeding after a legal entry costs five seconds once per visit, even across the lap line', () => {
  const r = practice({ s: PIT_IN - 0.1, d: FAST_LANE, v: 21, penalty: 5 })
  const [c] = r.cars
  play(r, { you: power })
  assert.ok(c.inPits && !c.pitSpeeding && c.penalty === 5)
  for (let i = 0; i < 120; i++) play(r, { you: power })
  assert.ok(c.v > PIT_SPEED + 5 && !c.limiting && c.pitSpeeding)
  assert.equal(c.penalty, 10)
  for (let i = 0; i < 70; i++) play(r, { you: brake })
  assert.ok(c.v < PIT_SPEED)
  while (c.inPits && r.tick < 2400) play(r, { you: power })
  assert.ok(c.s >= PIT_OUT && !c.inPits && !c.pitSpeeding && !c.pitServed)
  assert.equal(c.penalty, 10)
  c.s = PIT_IN - 0.1
  for (let i = 0; i < 12; i++) play(r, { you: power })
  assert.ok(c.inPits && c.pitSpeeding)
  assert.equal(c.penalty, 15)
})

test('Hard service requires a stationary, aligned car in its own free bay and never changes its pose or gear', () => {
  const box = { s: 35, d: BOX_X - 0.7, hdg: 0.1, steer: 0.2, inPits: true, gear: 3 }
  for (const props of [
    { s: 30 },
    { s: 39 },
    { d: 23 },
    { d: 26.55 },
    { hdg: 0.5 },
    { driver: 2 },
    { v: 0.2 },
  ]) {
    const r = practice({ ...box, ...props })
    play(r, { you: neutral })
    assert.ok(!r.cars[0].pitApproach && !r.cars[0].pitService)
  }
  const r = practice(box)
  const [c] = r.cars
  const peer = { ...makeCar(1), ...box, id: 'peer', driver: 1, s: 41, pitServed: true, start: 'away' }
  r.cars.push(peer)
  assert.ok(occupied(c, r.cars))
  play(r, { you: neutral })
  assert.ok(!c.pitService)
  peer.s += 5
  const pose = () => [c.s, c.d, c.hdg, c.steer, c.gear]
  const parked = pose()
  play(r, { you: neutral })
  assert.equal(c.pitService, 2.65)
  while (c.pitService) {
    play(r, { you: { ...power, reset: true, shift: -1 } })
    assert.deepEqual(pose(), parked)
    assert.ok(!c.v && !c.repair && !c.pitApproach)
  }
  assert.ok(c.pitServed)
  for (let i = 0; i < 12; i++) play(r, { you: power })
  assert.ok(c.v > 0 && c.gear === 3)
})

test('the steering wheel still shows the box in the last two metres of a Hard stop', () => {
  const r = practice({ s: 37, d: BOX_X, inPits: true })
  const [c] = r.cars
  const text = []
  const screen = { getContext: () => ({ fillText: (word) => text.push(word), fillRect() {} }) }
  instruments(screen, c, false)
  assert.ok(text.includes('EXIT'))
  text.length = 0
  instruments(screen, c, true)
  assert.ok(text.includes('BOX') && text.includes('0m') && !text.includes('EXIT'))
  play(r, { you: neutral })
  assert.equal(c.s, 37)
  assert.equal(c.pitService, 2.65)
})

test('Hard pit replay matches unassisted steps but only a server packet can award the penalty', () => {
  const r = practice({ s: 10, d: FAST_LANE, v: PIT_SPEED, throttle: 1, inPits: true })
  const [c] = r.cars
  const history = controlHistory()
  c.inputId = history.record(power, 0)
  const packet = structuredClone(r)
  const original = structuredClone(packet)
  const truth = structuredClone(r)
  for (let i = 0; i < 6; i++) play(truth, { you: power })
  present(r, c, packet, history, 100, 0, 0.1, power)
  assert.ok(c.v > PIT_SPEED + 0.4 && !c.limiting)
  assert.ok(Math.abs(c.v - truth.cars[0].v) < 1e-6)
  assert.equal(truth.cars[0].penalty, 5)
  assert.equal(c.penalty, 0)
  assert.deepEqual(packet, original)
  present(r, c, truth, history, 100, 100, DT, power)
  assert.equal(c.penalty, 5)
})

test('Hard cockpit settings report Off even with a saved On preference or minimal HUD', () => {
  for (const minimal of [false, true]) {
    for (const showLine of [false, true]) {
      const panel = cockpitPanel({ minimal, showLine, lineAvailable: false })
      assert.match(panel, /data-a="racing-line"[^>]*aria-pressed="false"[^>]* disabled>/)
      assert.match(panel, /Unavailable on Hard/)
      const other = cockpitPanel({ minimal, showLine, lineAvailable: true })
      assert.ok(other.includes(`data-a="racing-line" aria-pressed="${showLine}"`))
      assert.doesNotMatch(other, /Unavailable on Hard| disabled>/)
    }
  }
})
