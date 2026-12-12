import { test } from 'node:test'
import assert from 'node:assert/strict'
import { play, race, order, officialTime } from '../src/race.js'
import { lightCount, startingInput } from '../src/start.js'
import { steeringAxis } from '../src/controls.js'
import { LENGTH } from '../src/track.js'
const gas = { gas: 1, brake: 0, steer: 0 }
const arm = { ...gas, clutch: true }
const single = () => race([{ id: 'me' }], 1)

test('the grid holds the five lamps without announcing lights-out', () => {
  const r = single()
  const lit = new Set()
  for (let i = 0; r.tick < 0; i++) {
    assert.ok(i < 430)
    lit.add(lightCount(r.tick))
    play(r, { me: arm })
    assert.equal(r.cars[0].s, -5)
  }
  assert.deepEqual([...lit], [0, 1, 2, 3, 4, 5])
  assert.equal(lightCount(r.tick), 0)
  assert.equal(JSON.stringify(r).includes('hold'), false)
  for (let i = 0; i < 18; i++) play(r, { me: arm })
  assert.equal(r.cars[0].v, 0)
  assert.ok(r.cars[0].rev > 0.99)
  play(r, { me: gas })
  assert.ok(r.cars[0].v > 0)
  assert.equal(r.cars[0].penalty, 0)
  assert.equal(r.cars[0].reaction, 0.3)
})
test('throttle held across the start is locked out until a fresh press and incurs exactly one penalty', () => {
  const r = single(),
    c = r.cars[0]
  while (r.tick < 45) play(r, { me: gas })
  assert.equal(c.penalty, 5)
  assert.equal(c.v, 0)
  assert.equal(c.s, -5)
  play(r, { me: { ...gas, gas: 0 } })
  play(r, { me: gas })
  assert.ok(c.v > 0)
  assert.equal(c.penalty, 5)
  play(r, { me: { ...gas, reset: true } })
  assert.equal(c.penalty, 5)
})
test('even a short press or premature clutch release counts, packet loss alone does not', () => {
  const r = single(),
    c = r.cars[0]
  play(r, { me: arm })
  for (let i = 0; i < 25; i++) play(r, {})
  assert.equal(c.penalty, 0)
  startingInput(c, gas, -1)
  startingInput(c, { ...gas, gas: 0 }, -1)
  assert.equal(c.penalty, 5)
  const fresh = single().cars[0]
  startingInput(fresh, gas, -1)
  startingInput(fresh, { ...gas, gas: 0 }, -1)
  assert.equal(fresh.penalty, 5)
  const normal = single()
  while (normal.tick < 0) play(normal, {})
  play(normal, { me: gas })
  assert.equal(normal.cars[0].penalty, 0)
  assert.ok(normal.cars[0].v > 0)
})
test('penalty changes the classification and a closing AI can still take the win', () => {
  const r = race([{ id: 'p' }, { id: 'b', bot: true }], 1)
  r.tick = 6000
  const [p, b] = r.cars
  for (const c of [p, b]) Object.assign(c, { start: 'away', lap: 1, split: 2, v: 38, d: 0 })
  p.s = LENGTH - 0.1
  p.penalty = 5
  b.s = LENGTH - 35
  play(r, { p: gas })
  assert.ok(p.finish && !r.done)
  for (let i = 0; i < 200 && !r.done; i++) play(r, {})
  assert.equal(r.done, true)
  assert.ok(b.finish > p.finish && officialTime(b) < officialTime(p))
  assert.equal(r.cars.slice().sort(order)[0], b)
  assert.equal(p.last, p.finish - 2)
})
test('practice starts directly and a controller has a dead zone, progressive centre and full lock', () => {
  const r = race([{ id: 'p' }], Infinity)
  play(r, { p: gas })
  assert.ok(r.cars[0].v > 0)
  assert.equal(steeringAxis(0.05), 0)
  assert.ok(steeringAxis(0.5) < 0.4)
  assert.equal(steeringAxis(-0.7), -steeringAxis(0.7))
  assert.equal(steeringAxis(1), 1)
})
