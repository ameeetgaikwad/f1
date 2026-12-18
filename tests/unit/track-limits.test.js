import assert from 'node:assert/strict'
import test from 'node:test'
import { LENGTH, sample } from '../../src/circuit/track.js'
import { DT, play, race } from '../../src/race/race.js'
import { wheelSurface } from '../../src/sim/sim.js'
import { currentLapWarning } from '../../src/ui/lap-warning.js'
import { lapFeedback, rankPanel } from '../../src/ui/leaderboard-panel.js'

function driving(laps = 1) {
  const state = race([{ id: 'you', driver: 0 }], laps, { difficulty: 'beginner' })
  const [car] = state.cars
  state.tick = 2 / DT
  Object.assign(car, { start: 'away', s: 52, lap: 1, v: 40 })
  return { state, car }
}

test('the last tyre leaving the asphalt invalidates just that lap, even for one step', () => {
  const { state, car } = driving(3)
  const edge = -sample(car.s).width
  const tyres = () => [0, 1, 2, 3].map((i) => wheelSurface(car, i))
  car.d = edge - 0.82
  play(state, {})
  assert.deepEqual(tyres(), ['paint', 'asphalt', 'paint', 'paint'])
  assert.ok(!car.invalid && !currentLapWarning(car))
  car.d = edge - 0.88
  play(state, {})
  assert.ok(tyres().every((s) => s === 'paint'))
  assert.ok(car.invalid && currentLapWarning(car))
  car.d = 0
  play(state, {})
  assert.ok(!car.off && currentLapWarning(car))

  state.tick = 125 / DT
  car.s = LENGTH - 0.001
  play(state, {})
  assert.ok(!car.validLap && !car.invalid && !currentLapWarning(car))
  assert.equal(car.lastLapIssue, 'off-track')
  state.tick = 250 / DT
  car.s = 2 * LENGTH - 0.001
  play(state, {})
  assert.equal(car.validLap.number, 2)
  assert.equal(car.lastLapIssue, '')
  assert.equal(currentLapWarning(driving().car), '', 'a restart has a fresh car')
})

test('an excursion on the finish tick explains a missing time without losing the race result', () => {
  const { state, car } = driving()
  state.tick = 125 / DT
  Object.assign(car, { s: LENGTH - 0.001, d: -sample(0).width - 1 })
  play(state, {})
  assert.ok(state.done && car.finish && !car.invalid && !car.validLap)
  assert.match(rankPanel(null, 'beginner', car), /No valid lap.*Beginner.*All four tyres/)
  const earlier = { state: 'ranked', ms: 124000, result: { improved: true, rank: 2, board: 'beginner' } }
  const html = rankPanel(earlier, 'beginner', { ...car, qualifying: { time: 124 } })
  assert.match(html, /All four tyres.*last lap/)
  assert.match(html, /New personal best.*2:04\.000/)
})

test('an impact, recovery or an untimed excursion does not get a track limits warning', () => {
  const { state, car } = driving()
  Object.assign(car, { d: 0, impact: 1 })
  play(state, {})
  assert.ok(car.off && !car.invalid && !currentLapWarning(car))
  play(state, { you: { reset: true } })
  assert.ok(car.invalid)
  assert.match(currentLapWarning(car), /Recover used/)
  assert.doesNotMatch(rankPanel(null, 'beginner', car), /All four tyres/)
  const practice = driving(Infinity)
  Object.assign(practice.car, { s: -6, d: -11, lap: 0 })
  play(practice.state, {})
  assert.ok(practice.car.off && !practice.car.invalid && !currentLapWarning(practice.car))
})

test('a recovery stays distinct from an excursion at the line, then a clean lap gets its own feedback', () => {
  const { state, car } = driving(2)
  play(state, { you: { reset: true } })
  while (car.repair) play(state, {})
  state.tick = 125 / DT
  Object.assign(car, { s: LENGTH - 0.001, v: 40, d: -11 })
  play(state, {})
  assert.match(lapFeedback(car), /Lap 1 · 2:05\.000 · Recover used · Lap invalid/)
  assert.equal(currentLapWarning(car), '')
  assert.match(rankPanel(null, 'beginner', car, false), /Last lap invalid.*Recover/)
  state.tick = 250 / DT
  Object.assign(car, { s: LENGTH * 2 - 0.001, d: 0 })
  play(state, {})
  assert.equal(car.validLap.number, 2)
  assert.match(lapFeedback(car, { state: 'offline', ms: 125000 }), /Lap 2 .*Upload failed.*retry/)
  assert.doesNotMatch(rankPanel({ state: 'offline', ms: 125000 }, 'beginner', car), /Recover|invalid/)
})
