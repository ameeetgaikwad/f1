import test from 'node:test'
import assert from 'node:assert/strict'
import { LENGTH, sample } from '../../src/circuit/track.js'
import { DT, play, race, neutral, officialTime } from '../../src/race/race.js'
import { botInput, step, makeCar, resetCar, collisions, wheelSurface } from '../../src/sim/sim.js'
import { controlHistory, present } from '../../src/net/prediction.js'
import { ARM, TYRE, REAR_WING, FLOOR } from '../../src/sim/damage.js'
import {
  PIT_IN,
  PIT_LEFT,
  PIT_OUT,
  PIT_SPEED,
  BOX_X,
  ENTRY,
  EXIT,
  FAST_LANE,
  boxStation,
  boxDistance,
  pitStation,
  pitWork,
  outerEdge,
  occupied,
} from '../../src/circuit/pitlane.js'
import { pitMotion } from '../../src/venue/pit-crew.js'
import { pitInput } from '../support/pit-input.js'

const pedal = { gas: 1, brake: 0, steer: 0 }
const roll = (props = {}) =>
  Object.assign(
    makeCar(0),
    { driver: 0, id: 'p', s: PIT_IN - 1, d: FAST_LANE, v: 21, penalty: 0, lap: 1, start: 'away' },
    props,
  )
const box = (props = {}) => roll({ inPits: true, d: BOX_X, s: 31, v: 6, ...props })
const almost = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)

test('both tapers meet the track rail and wheels stay on pit asphalt across the lap seam', () => {
  almost(outerEdge(ENTRY), sample(ENTRY).right)
  almost(outerEdge(EXIT), sample(EXIT).right)
  for (const n of [0, 1, 5]) {
    for (const station of [PIT_IN - 15, PIT_IN, -0.3, 0, 1, PIT_OUT, PIT_OUT + 45]) {
      const c = roll({ s: n * LENGTH + station })
      almost(pitStation(c.s), station)
      for (let i = 0; i < 4; i++) assert.equal(wheelSurface(c, i), 'asphalt')
    }
  }
})
test('entry needs a timely lift, a single speeding penalty stacks with the jump start and survives recovery', () => {
  const c = roll({ penalty: 5, v: 41 })
  for (let i = 0; i < 8; i++) step(c, pedal, DT)
  assert.ok(c.inPits && c.v > 35 && c.limiting && c.pitSpeeding)
  assert.equal(c.penalty, 10)
  for (let i = 0; i < 730; i++) step(c, pedal, DT)
  assert.equal(c.penalty, 10)
  assert.ok(c.v < PIT_SPEED && c.v > PIT_SPEED - 0.35)
  resetCar(c)
  assert.equal(c.inPits, false)
  assert.equal(c.penalty, 10)
  assert.equal(officialTime({ ...c, finish: 125 }), 135)
  const clean = roll({ v: 21 })
  for (let i = 0; i < 540; i++) step(clean, pedal, DT)
  assert.equal(clean.penalty, 0)
  assert.equal(clean.hits, 0)
  assert.ok(clean.limiting && !clean.pitSpeeding && clean.inPits)
})
test('the splitter is solid head-on, from the track and from inside the pit lane', () => {
  const nose = roll({ s: PIT_IN - 4.05, d: 14.41, v: 74 })
  for (let i = 0; i < 5; i++) step(nose, pedal, DT)
  assert.ok(nose.wrecked && nose.damage[0] === 1 && nose.damage[1] === 1)
  assert.ok(nose.s <= PIT_IN - 2.74 && !nose.inPits && nose.v === 0)
  const main = roll({ s: 15, d: 11.78, hdg: 0.51, v: 21 })
  const pit = box({ d: 17.44, hdg: -0.51, v: 21 })
  for (const c of [main, pit]) step(c, neutral, DT)
  assert.ok(main.d < 12 && main.hits && main.hitSide === 1 && !main.inPits)
  assert.ok(pit.d > PIT_LEFT + 1 && pit.hits && pit.hitSide === -1 && pit.inPits)
})
for (const difficulty of ['intermediate', 'hard'])
  test(`all eleven team boxes can be reached, serviced and exited on ${difficulty}`, () =>
    driveBoxes(difficulty))

function driveBoxes(difficulty) {
  const hard = difficulty === 'hard'
  for (let i = 0; i < 11; i++) {
    const state = race([{ driver: i * 2 + 1, id: 'p' }], 3, { difficulty }),
      c = state.cars[0]
    state.tick = 5700
    Object.assign(c, { s: LENGTH - 605, d: 5, lap: 1, start: 'away', v: 29 })
    c.wear = 0.6
    c.tyreWear.fill(0.6)
    if (i % 2) c.damage[0] = 1
    let previous = c.s,
      input,
      serviced = 0,
      release = false
    for (let f = 0; f < 4000 && c.s < LENGTH + 248; f++) {
      if (f % 3 === 0) input = pitInput(c, hard)
      if (hard) assert.ok(!c.pitApproach && !c.limiting && c.gear === 1)
      if (c.pitService) {
        serviced++
        if (hard) {
          assert.ok(Math.abs(c.d - BOX_X) < 0.1)
          assert.ok(boxDistance(c) > 0.8 && boxDistance(c) < 1)
          assert.equal(c.s, previous)
        } else {
          assert.equal(c.d, BOX_X)
          almost(c.s, LENGTH + boxStation(i))
        }
        assert.equal(c.v, 0)
        assert.equal(c.damage[0], i % 2)
      }
      play(state, { p: input })
      if (c.pitServed && !release) {
        assert.equal(c.wear, 0)
        release = true
      }
      assert.ok(c.s >= previous && c.s - previous < 0.55)
      previous = c.s
    }
    assert.ok(release && !c.inPits && !c.pitServed)
    assert.ok(c.s >= LENGTH + 248 && c.d < 6)
    assert.equal(c.hits, 0)
    assert.equal(c.penalty, 0)
    assert.equal(c.lap, 2)
    assert.ok(!c.invalid && c.last > 110 && c.best > 110)
    assert.equal(c.damage[0], 0)
    assert.equal(serviced, i % 2 ? 459 : 159)
  }
}
test('a front-wing stop replaces front aero and tyres only, with no immunity or penalty reduction', () => {
  const c = box({ penalty: 5 })
  c.damage[1] = 1
  c.damage[TYRE + 2] = 0.89
  c.damage[REAR_WING] = 0.9
  c.damage[ARM + 1] = 0.45
  c.damage[FLOOR] = 0.48
  c.wear = c.heat = 0.63
  c.tyreWear.fill(c.wear)
  c.surfaceHeat.fill(c.heat)
  const before = c.damage
  const state = { ...race([], 3, { difficulty: 'intermediate' }), cars: [c] }
  state.tick = 400
  play(state, { p: pedal })
  assert.ok(c.pitApproach)
  for (let i = 0; i < 700 && !c.pitServed; i++) {
    assert.strictEqual(c.damage, before)
    play(state, { p: { ...pedal, reset: true, shift: 1 } })
  }
  assert.equal(boxDistance(c), 0)
  assert.equal(c.gear, 1)
  assert.equal(c.brake + c.throttle + c.v + c.repair + c.ghost, 0)
  assert.equal(c.penalty, 5)
  assert.deepEqual(c.damage.slice(0, 7), [0, 0, 0.9, 0, 0, 0, 0])
  assert.equal(c.damage[ARM + 1], 0.45)
  assert.equal(c.damage[FLOOR], 0.48)
  assert.equal(c.wear + c.heat + Math.max(...c.surfaceHeat, ...c.tyreWear), 0)
  assert.equal(before[1], 1)
  assert.equal(before[TYRE + 2], 0.89)
  assert.equal(pitWork(c, [c], DT), false)
})
test('the fast lane, a missed stop, a wreck and two drivers sharing a pit box cannot trigger extra service', () => {
  for (const props of [
    { v: 8.5 },
    { s: 36.1 },
    { d: FAST_LANE },
    { wrecked: true },
    { hdg: 0.9 },
    { inPits: false },
  ]) {
    const c = box(props)
    assert.equal(pitWork(c, [c], DT), false)
    assert.equal(c.pitService + c.pitApproach, 0)
  }
  const first = box({ s: 34 }),
    second = box({ driver: 1, s: 27 })
  const cars = [first, second]
  assert.ok(pitWork(first, cars, DT))
  assert.ok(occupied(second, cars))
  assert.equal(pitWork(second, cars, DT), false)
  for (let i = 0; i < 320 && !first.pitServed; i++) pitWork(first, cars, DT)
  assert.ok(first.pitServed && occupied(second, cars))
  first.s += 6.5
  assert.ok(pitWork(second, cars, DT))
})
test('cockpit, mirrors and remote service use the same motion clock, without client-side release', () => {
  const pose = (t) => pitMotion({ pitService: 7.65 - t, pitTotal: 7.65 })
  assert.equal(pose(0).lift, 0)
  assert.ok(pose(0.4).lift > 0.066 && pose(0.84).wheels > 0.8)
  assert.ok(pose(1.11).hideWheels && !pose(1.11).freshWheels)
  assert.ok(!pose(1.41).hideWheels && pose(1.41).freshWheels)
  assert.ok(!pose(5.5).wing && pose(5.65).wing)
  assert.equal(pose(7.5).lift, 0)
  const h = controlHistory(),
    r = race([{ id: 'p' }], 3),
    c = r.cars[0]
  Object.assign(c, box({ inputId: h.record(pedal, 0), pitService: 0.12, pitTotal: 2.65, s: 36, v: 0 }))
  const snapshot = structuredClone(r)
  present(r, c, snapshot, h, 700, 520, DT, pedal)
  assert.equal(c.pitService, 0.12)
  assert.equal(c.v, 0)
  assert.equal(c.s, 36)
  const rival = box({ v: 38, s: 31.35 })
  collisions([c, rival], DT)
  assert.equal(c.hits + c.v, 0)
  assert.ok(rival.hits && rival.v === 0 && rival.s < 31 && rival.damage[0] === 1)
  assert.equal(c.s, 36)
})
test('computer takeover drives a disconnected car out of the pits without crossing the wall', () => {
  const c = box({ s: 36, v: 0, pitServed: true, bot: true })
  for (let i = 0; i < 1200 && c.s < 250; i++) step(c, botInput(c, [c], DT), DT)
  assert.ok(c.s >= 250)
  assert.ok(c.d < 9 && !c.inPits)
  assert.equal(c.hits, 0)
})
