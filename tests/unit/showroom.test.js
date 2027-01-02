import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspectionControls, inspectionKey } from '../../src/scene/showroom.js'

function setup(t, { width = 1280, height = 720, reduce = false } = {}) {
  let now = 0
  const before = { innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight }
  const ratio = globalThis.devicePixelRatio
  Object.assign(globalThis, { innerWidth: width, innerHeight: height, devicePixelRatio: 1 })
  t.mock.method(performance, 'now', () => now)
  t.after(() => Object.assign(globalThis, before, { devicePixelRatio: ratio }))
  const canvas = { addEventListener() {}, clientWidth: width, clientHeight: height }
  const view = inspectionControls(canvas, () => true, reduce)
  return {
    canvas,
    view,
    tick: (ms) => (now += ms),
    key: (driver = 0) => inspectionKey(view.preview(), driver, canvas),
  }
}

test('An untouched parked car keeps its picture', (t) => {
  const { key, tick } = setup(t)
  const first = key()
  for (let i = 0; i < 60; i++) {
    tick(16.7)
    assert.equal(key(), first)
  }
})

test('Turning, zooming, a new car and a new window size each change the picture', (t) => {
  const { view, canvas, key } = setup(t)
  const seen = new Set([key()])
  const changed = (why) => {
    const next = key()
    assert.ok(!seen.has(next), why)
    seen.add(next)
  }
  view.rotate(0.01, 0)
  changed('rotate')
  view.rotate(0, 0.01)
  changed('tilt')
  view.changeZoom(1.1)
  changed('zoom')
  canvas.clientWidth = 900
  changed('width')
  canvas.clientHeight = 500
  changed('height')
  globalThis.devicePixelRatio = 2
  changed('pixel density')
  assert.notEqual(key(1), key(0))
})

test('Pushing against the zoom or tilt limit keeps the picture', (t) => {
  const { view, key } = setup(t)
  view.changeZoom(100)
  view.rotate(0, 100)
  const limit = key()
  view.changeZoom(2)
  view.rotate(0, 1)
  assert.equal(key(), limit)
})

test('A camera move changes every frame, ends on its final pose and then holds', (t) => {
  const { view, key, tick } = setup(t)
  let last = key()
  view.select('Rear')
  for (let i = 0; i < 24; i++) {
    tick(16)
    const next = key()
    assert.notEqual(next, last)
    last = next
  }
  tick(16)
  last = key()
  assert.deepEqual(view.preview().pose.slice(0, 3), [0, 0.55, 2.08])
  tick(500)
  assert.equal(key(), last)
})

test('Reduced motion jumps to the new angle and holds', (t) => {
  const { view, key, tick } = setup(t, { reduce: true })
  const before = key()
  view.select('Side')
  const after = key()
  assert.notEqual(after, before)
  tick(100)
  assert.equal(key(), after)
})
