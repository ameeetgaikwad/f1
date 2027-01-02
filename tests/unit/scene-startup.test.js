import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { rivalCars } from '../../src/scene/rivals.js'
import { linkReflectionFilters, programsLinked, startLinking } from '../../src/scene/programs.js'
import { drivers, grid } from '../../src/race/roster.js'

function pool() {
  const log = { built: [], repainted: [] }
  const rivals = rivalCars(
    (driver) => {
      log.built.push(driver)
      return { driver }
    },
    (car, driver) => {
      log.repainted.push([car.driver, driver])
      car.driver = driver
    },
  )
  return { rivals, log }
}
const solo = (driver) =>
  grid([{ driver }], true)
    .map((seat) => seat.driver)
    .filter((other) => other !== driver)
const race = (rivals, field) => {
  const cars = field.map((driver) => rivals.get(driver, field))
  assert.equal(new Set(cars).size, field.length, 'Two rivals share a car')
  assert.deepEqual(
    cars.map((car) => car.driver),
    field,
  )
}

test('The menu prepares one rival at a time and the race builds none', () => {
  const { rivals, log } = pool()
  const field = solo(0)
  for (let i = 1; i <= field.length; i++) {
    rivals.prepare(field)
    assert.equal(log.built.length, i)
  }
  rivals.prepare(field)
  race(rivals, field)
  assert.deepEqual(log, { built: field, repainted: [] })
})

test('Any driver, room or human-only grid reuses the same cars', () => {
  const { rivals, log } = pool()
  rivals.get(2, [])
  for (let driver = 0; driver < drivers.length; driver++) {
    const field = solo(driver)
    for (let i = 0; i < 8; i++) rivals.prepare(field)
    log.repainted.length = 0
    race(rivals, field)
    assert.deepEqual(log.repainted, [], 'The race had to repaint a prepared car')
  }
  race(rivals, [21, 1, 17, 3, 11, 5, 9])
  race(rivals, [20])
  assert.equal(log.built.length, 7)
  assert.equal([...rivals.all()].length, 7)
})

test('A race started before its rivals are ready still gets every car', () => {
  const { rivals, log } = pool()
  rivals.prepare(solo(0))
  rivals.prepare(solo(0))
  race(rivals, solo(0))
  assert.equal(log.built.length, 7)
})

test('A human-only grid does not build or repaint cars for empty seats', () => {
  const { rivals, log } = pool()
  rivals.get(2, [])
  for (let i = 0; i < 5; i++) rivals.prepare([9])
  race(rivals, [9])
  assert.deepEqual(log, { built: [2], repainted: [[2, 9]] })
  for (let i = 0; i < 5; i++) rivals.prepare([])
  assert.deepEqual(log.built, [2])
})

function fakeRenderer({ programs = [], lost = false } = {}) {
  const compiled = []
  let target = null
  return {
    compiled,
    info: { programs },
    getContext: () => ({ isContextLost: () => lost }),
    getRenderTarget: () => target,
    setRenderTarget: (next) => (target = next),
    compile: (object) => compiled.push({ target, name: object.material?.name }),
  }
}

test('Linking waits for every program and restores the render target', async () => {
  let checks = 0
  const renderer = fakeRenderer({ programs: [{ isReady: () => true }, { isReady: () => ++checks > 3 }] })
  const offscreen = {}
  startLinking(renderer, {}, {}, offscreen)
  assert.equal(renderer.compiled[0].target, offscreen)
  assert.equal(renderer.getRenderTarget(), null)
  await programsLinked(renderer)
  assert.equal(checks, 4)
})

test('A lost context does not hold the loading screen forever', async () => {
  await programsLinked(fakeRenderer({ programs: [{ isReady: () => null }], lost: true }))
})

// This reaches into three's generator. If an upgrade changes it, the game still
// works but these programs block the page again.
test('All four reflection filters link before the textures arrive', () => {
  const renderer = fakeRenderer()
  const offscreen = new T.WebGLRenderTarget(1, 1)
  linkReflectionFilters(renderer, offscreen)
  assert.deepEqual([...new Set(renderer.compiled.map((c) => c.name))].sort(), [
    'PMREMCubemapToCubemap',
    'PMREMEquirectangularToCubemap',
    'PMREMGGXConvolution',
    'PMREMGGXIntegration',
  ])
  assert.ok(renderer.compiled.every((c) => c.target === offscreen))
})
