// Run against local Vite with L5 models in public/models/trackday or set
// RIGS to a folder containing temporary GLBs with the same node contract.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const base = process.env.URL || 'http://localhost:5173'
const out = process.env.OUT || 'test-results/trackday-scene'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 620 }, hasTouch: true })
  page.setDefaultTimeout(45000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('GL_INVALID')) errors.push(m.text())
  })
  // Isolate the frame API from the game's UI, sockets and animation loop.
  await page.route('**/__scene', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<style>body{margin:0}canvas{width:100%;height:100%;display:block}</style><canvas></canvas>',
    }),
  )
  await page.route('**/src/trackday/renderer.js*', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(
      'function resize(',
      `
      window.probe = { T, camera, renderer, assets, seats, resize, get bay(){return bay}, get track(){return track} }
      function resize(`,
    )
    await route.fulfill({ response, body })
  })
  const downloads = {}
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await page.route('**/models/trackday/*.glb', async (route) => {
    const file = path.basename(route.request().url())
    downloads[file] = (downloads[file] || 0) + 1
    if (file === 'venue.glb' && downloads[file] === 1) {
      return route.fulfill({ contentType: 'model/gltf-binary', body: 'invalid' })
    }
    if (file === 'i20.glb') await held
    if (process.env.RIGS) await route.fulfill({ path: path.join(process.env.RIGS, file) })
    else await route.continue()
  })
  await page.goto(base + '/__scene')
  await page.evaluate(async () => {
    const { createRenderer } = await import('/src/trackday/renderer.js')
    window.canvas = document.querySelector('canvas')
    window.api = createRenderer(canvas)
    window.show = (carId) => api.garage(Object.freeze({ carId, name: 'Touring' }), 1 / 60)
    window.state = Object.freeze({
      tick: 25,
      cars: Object.freeze(
        [
          ['two', 'i20', 'Bravo', -11, -1],
          ['one', 'i20', 'Touring', -19, 0],
          ['three', 'vitara', 'River', -8, 2.1],
          ['four', 'xcent', 'Delta', -9, -4],
          ['five', 'venue', 'Ocean', -14, 4],
        ].map(([id, carId, name, s, d]) =>
          Object.freeze({
            id,
            carId,
            name,
            s,
            d,
            hdg: 0,
            v: id === 'one' ? 15 : 0,
            steer: id === 'one' ? 0.45 : 0,
            brake: id === 'two' ? 1 : 0,
            headlights: id === 'one',
            dnf: false,
          }),
        ),
      ),
    })
    show('venue')
  })
  await page.waitForFunction(() => Number.isFinite(probe.assets.get('venue')?.retry))
  await page.evaluate(() => {
    show('venue')
    if (probe.seats.size) throw Error('Failed model attached')
    const clock = performance.now.bind(performance)
    performance.now = () => clock() + 31000
    show('i20')
    show('xcent')
  })
  const loaded = (...ids) =>
    page.waitForFunction((ids) => ids.every((id) => probe.assets.get(id)?.model), ids)
  await loaded('xcent')
  await page.waitForFunction(() => probe.bay.scene.environment)
  release()
  await loaded('i20')
  const capture = async (label, action) => {
    const { image, metrics } = await page.evaluate(
      ({ label, action }) => {
        const { T, camera, renderer, seats, assets } = probe
        if (action === 'cabin' || action === 'chase') api.render(state, 'one', action, 1 / 60)
        else show(action)
        const metrics = { ...renderer.info.render, width: canvas.width, height: canvas.height }
        if (!seats.has('one')) {
          const [rig] = seats.values()
          if (rig.source !== assets.get(action).model) throw Error('Stale model in ' + label)
          const box = assets
            .get(action)
            .bounds.clone()
            .applyMatrix4(
              new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
            )
          const size = box.getSize(new T.Vector3()).multiplyScalar(0.5)
          metrics.fit = [size.x, size.y]
          if (box.getCenter(new T.Vector3()).setZ(0).length() > 0.001) throw Error('Off-centre garage')
        }
        const gl = renderer.getContext()
        if (gl.getError()) throw Error('WebGL error in ' + label)
        return { image: canvas.toDataURL(), metrics }
      },
      { label, action },
    )
    assert.ok(metrics.triangles > 38000)
    if (metrics.fit && label !== 'rear') {
      assert.ok(Math.max(...metrics.fit) >= 0.65)
      assert.ok(Math.max(...metrics.fit) <= 0.9)
    }
    fs.writeFileSync(path.join(out, label + '.png'), Buffer.from(image.split(',')[1], 'base64'))
    console.log(label, metrics)
    return metrics
  }
  await capture('garage', 'xcent')
  await page.setViewportSize({ width: 390, height: 844 })
  await capture('phone', 'i20')
  await page.evaluate(() => {
    api.orbit(Math.PI + 0.48, 0.09)
    api.zoom(-0.17)
  })
  const rear = await capture('rear', 'i20')
  assert.ok(rear.fit[0] > 0.9)
  await page.setViewportSize({ width: 960, height: 540 })
  await page.evaluate(() => api.render(state, 'one', 'cabin', 1 / 60))
  await loaded('vitara', 'venue')
  await page.waitForFunction(
    () => probe.track.scene.environment && probe.track.scene.getObjectByName('Start light 5'),
  )
  await capture('cabin', 'cabin')
  const visible = await page.evaluate(() => {
    const { seats, camera, T } = probe
    const node = (id, name) => seats.get(id).root.getObjectByName(name)
    for (const { id } of state.cars) {
      const { root } = seats.get(id)
      const eye = node(id, 'CameraCabin')?.getWorldPosition(new T.Vector3())
      const ahead = new T.Vector3(0, 0, -1).applyQuaternion(root.quaternion)
      const ray = new T.Raycaster(eye, ahead, 0.035, 3)
      const opaque = []
      root.traverseVisible((part) => {
        if (part.isMesh && !part.material.transparent && !part.material.transmission) opaque.push(part)
      })
      if (ray.intersectObjects(opaque, false).length) throw Error('Cabin obstructed for ' + id)
      for (const marker of ['PlateFront', 'PlateRear']) {
        const direction = node(id, marker).getWorldDirection(new T.Vector3())
        const outward = direction.dot(ahead) * (marker === 'PlateFront' ? 1 : -1)
        if (outward < 0.9) throw Error('Inward plate on ' + id)
      }
      for (const name of [
        'CameraCabin',
        'CameraChase',
        'WheelFL',
        'WheelFR',
        'WheelRL',
        'WheelRR',
        'HeadlightL',
        'HeadlightR',
        'BrakeLightL',
        'BrakeLightR',
        'PlateFront',
        'PlateRear',
        'SteeringWheel',
      ]) {
        if (!node(id, name)) throw Error('Missing ' + id + ' ' + name)
      }
    }
    const at = (name) => node('one', name).getWorldPosition(new T.Vector3())
    const plate = (id, name) => node(id, name).children.at(-1).material.map
    return {
      seats: seats.size,
      mounted: at('CameraCabin').distanceTo(camera.position) < 1e-5,
      steered: node('one', 'WheelFL').rotation.y < 0 && node('one', 'WheelRL').rotation.y === 0,
      rolling: node('one', 'WheelRR').rotation.x < 0 && node('two', 'WheelRR').rotation.x === 0,
      lit:
        node('one', 'HeadlightR').children.at(-1).material.visible &&
        !node('two', 'HeadlightR').children.at(-1).material.visible &&
        node('two', 'BrakeLightL').children.at(-1).material.opacity === 1,
      plates:
        plate('one', 'PlateFront') === plate('one', 'PlateRear') &&
        plate('one', 'PlateRear') !== plate('two', 'PlateRear'),
    }
  })
  assert.deepEqual(visible, {
    seats: 5,
    mounted: true,
    steered: true,
    rolling: true,
    lit: true,
    plates: true,
  })
  await capture('chase', 'chase')
  const behind = await page.evaluate(() => probe.camera.position.z - probe.seats.get('one').root.position.z)
  assert.ok(behind > 3)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.evaluate(() => {
    // Feed the same resolution controller a run of slow phone frames
    // without making software WebGL draw them all.
    for (let i = 0; i < 42; i++) probe.resize(0.04)
    window.state = {
      tick: 3100,
      cars: state.cars.map((car) => ({ ...car, s: car.s + 1324, v: 19, headlights: false, brake: 1 })),
    }
  })
  const bend = await capture('bend', 'chase')
  assert.ok(bend.width < 844 && bend.height < 390)
  const back = await page.evaluate(() => {
    const { seats } = probe
    show('venue')
    const onlyDisplay = seats.size === 1
    api.dispose()
    api.dispose()
    return { onlyDisplay, remaining: seats.size }
  })
  assert.ok(back.onlyDisplay && !back.remaining)
  assert.deepEqual(downloads, { 'i20.glb': 1, 'xcent.glb': 1, 'vitara.glb': 1, 'venue.glb': 2 })
  assert.deepEqual(errors, [])
  console.log(visible, behind, back, downloads)
} finally {
  await browser.close()
}
