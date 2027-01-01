import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { LENGTH, wrap } from '../circuit/track.js'
import { corners } from '../sim/damage.js'
import { viewSize } from '../scene/optics.js'
import { carById } from './roster.js'
import { race } from './race.js'
import { compileScene, finishPrograms } from './programs.js'
import { vehicle, lensTexture, place, traffic } from './vehicle.js'
import { driverView, garageView } from './views.js'
import { release, sepang, workshop } from './stages.js'

const displayBounds = new T.Box3(new T.Vector3(-0.9, 0, -2), new T.Vector3(0.9, 1.55, 2))

export function createRenderer(canvas) {
  const mobile = matchMedia('(pointer: coarse)').matches
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  // Reading the error logs of a shader waits for the graphics card three times.
  renderer.debug.checkShaderErrors = !!import.meta.env?.DEV
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  const camera = new T.PerspectiveCamera(42, 1, 0.1, 1400)
  const size = viewSize(renderer, mobile)
  const inspection = garageView(camera)
  const drive = driverView(camera)
  const glow = lensTexture()
  const loader = new GLTFLoader()
  const assets = new Map(),
    seats = new Map()
  const display = Symbol()
  let bay,
    track,
    timer,
    warmup,
    spare,
    rehearsal,
    prepared = false,
    asked = -Infinity,
    drawn = 0,
    disposed = false
  let slow = 0,
    reduced = false
  let lastTick, lastDriver, lastGhost

  function resize(dt = 0) {
    if (disposed || !canvas.clientWidth || !canvas.clientHeight) return false
    if (mobile && dt > 0) {
      slow = T.MathUtils.clamp(slow + (dt > 0.036 ? 1 : dt < 0.023 ? -0.3 : 0), 0, 40)
      if (slow === 40 || slow === 0) reduced = slow === 40
    }
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    size(w, h, devicePixelRatio, reduced)
    camera.aspect = w / h
    return true
  }

  // Load each roster entry once. Only the next synchronous draw decides
  // which templates to attach, so late arrivals cannot change a selection.
  function template(carId, far) {
    const car = carById(carId)
    let asset = assets.get(carId)
    if (!asset) {
      asset = { color: car.color, retry: 0 }
      assets.set(carId, asset)
    }
    if (!far && !asset.model && performance.now() >= asset.retry) {
      asset.retry = Infinity
      loader
        .loadAsync(car.model)
        .then(async ({ scene }) => {
          if (disposed) return release(scene)
          asset.bounds = new T.Box3().setFromObject(scene, true)
          if (asset.bounds.isEmpty() || corners.some((corner) => !scene.getObjectByName('Wheel' + corner))) {
            release(scene)
            throw Error('Incomplete road car')
          }
          // The circuit was prepared with stand-ins. Keep them until this
          // body's shaders are ready too, as the driver may be out there.
          if (prepared && fit(scene)) {
            await finishPrograms(renderer.info.programs, () => disposed)
            if (disposed) return release(scene)
          }
          asset.model = scene
        })
        .catch((error) => {
          if (!disposed) console.warn('Road car unavailable', car.id, error)
          asset.retry = performance.now() + 30000
        })
    }
    return asset
  }

  function seat(id, asset, scene, far = false) {
    const source = far || !asset.model ? (asset.distant ??= traffic(asset.color)) : asset.model
    let rig = seats.get(id)
    if (rig?.source !== source) {
      rig?.dispose()
      rig = vehicle(source, glow, source === asset.distant)
      seats.set(id, rig)
      scene.add(rig.root)
    }
    rig.root.visible = true
    return rig
  }

  function removeUnused() {
    for (const [id, rig] of seats) {
      if (!rig.root.visible) {
        rig.dispose()
        seats.delete(id)
      }
    }
  }

  // All four bodies share their shaders. One seat that never leaves keeps the
  // programs of its lamps, plate and shade for every later start and rival.
  function fit(model = [...assets.values()].find((asset) => asset.model)?.model) {
    if (spare || !model) return false
    spare = vehicle(model, glow, false)
    renderer.compile(spare.root, camera, track.scene)
    if (bay) renderer.compile(spare.root, camera, bay.scene)
    return true
  }

  async function prepare() {
    const stopped = () => disposed
    const driving = () => disposed || lastDriver !== undefined
    const finish = () => finishPrograms(renderer.info.programs, stopped)
    track ??= sepang(mobile, camera)
    const { built, loaded, textures } = track
    // Decode and upload one image per pause instead of all in one frame.
    async function upload() {
      for (const texture of textures) {
        if (driving()) return
        renderer.initTexture(texture)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    await built
    if (disposed) return
    await compileScene(renderer, track.scene, camera, stopped)
    if (disposed) return
    const [asset] = assets.values()
    renderer.compile((asset.distant ??= traffic(asset.color)), camera, track.scene)
    fit()
    await finish()
    // The car may have arrived during the wait.
    if (!disposed && fit()) await finish()
    await upload()
    rehearsal = !driving()
    // Later images would otherwise upload together on the first lap.
    await loaded
    await upload()
    rehearsal = !driving()
  }

  function warm() {
    clearTimeout(timer)
    warmup ??= prepare().catch((error) => {
      // Let the drive begin and meet the same fault in its own frame.
      if (!disposed) console.warn('Circuit not prepared', error)
      prepared = true
    })
  }

  // Whether the circuit can appear without a freeze. Asking starts the work.
  function ready() {
    asked = performance.now()
    if (!prepared) warm()
    return prepared
  }

  // Draw the grid once behind the garage, into a corner that the garage paints
  // over in the same frame. This uploads the scenery and its shadows.
  function rehearse(choice) {
    rehearsal = false
    renderer.setScissor(0, 0, 2, 2)
    renderer.setScissorTest(true)
    render(race([{ ...choice, id: 'rehearsal' }], { laps: 0 }), 'rehearsal', 'cabin', 0)
    renderer.setScissorTest(false)
    prepared = true
  }

  function garage(choice, dt) {
    // A full-rate garage would slow the circuit down for a driver who waits.
    const now = performance.now()
    if (!prepared && !rehearsal && now - asked < 250 && now - drawn < 250) return
    if (!resize(dt)) return
    if (rehearsal) rehearse(choice)
    if (lastDriver !== undefined) {
      track.clear()
      lastDriver = undefined
    }
    const asset = template(choice.carId)
    bay ??= workshop(renderer, mobile, loader)
    for (const rig of seats.values()) rig.root.visible = false
    if (asset.model) seat(display, asset, bay.display).update(choice, false, 0)
    bay.status(asset.model ? '' : asset.retry === Infinity ? 'Loading car…' : 'Car model unavailable')
    removeUnused()
    inspection.position(asset.model ? asset.bounds : displayBounds)
    renderer.render(bay.scene, camera)
    drawn = performance.now()
    if (!timer && asset.model) timer = setTimeout(warm, 350)
  }

  function render(state, you, view, dt, { showLine = true } = {}) {
    const player = state.cars.find((car) => car.id === you)
    if (!player || !resize(dt)) return
    track ??= sepang(mobile, camera)
    // Online snapshots replace every car object. Use the race clock and
    // the start of ghosting to distinguish rematches and completed repairs.
    const cut = lastDriver !== you || state.tick < lastTick || player.ghost > lastGhost
    if (cut) track.clear()
    lastDriver = you
    lastTick = state.tick
    lastGhost = player.ghost
    for (const rig of seats.values()) rig.root.visible = false
    for (const car of state.cars) {
      const local = car.id === you
      const gap = Math.abs(wrap(car.s - player.s + LENGTH / 2) - LENGTH / 2)
      if (!local && (car.dnf || gap > 320)) continue
      const far = gap > (mobile ? 65 : 105)
      const asset = template(car.carId, far)
      const rig = seat(car.id, asset, track.scene, far)
      const inside = local && view !== 'chase'
      rig.update(car, inside, dt)
      place(rig.root, car)
      if (!far) track.fx.vehicle(rig.root, car, dt, asset.color, rig.hubs)
    }
    const driver = seats.get(you)
    const hit = drive(driver, player, view, cut ? 0 : dt, reducedMotion.matches)
    track.update(driver.root, player, state, showLine, dt, hit)
    removeUnused()
    renderer.render(track.scene, camera)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    clearTimeout(timer)
    for (const rig of seats.values()) rig.dispose()
    seats.clear()
    spare?.dispose()
    glow.dispose()
    bay?.dispose()
    track?.dispose()
    bay = track = null
    for (const { model, distant } of assets.values()) {
      if (model) release(model)
      if (distant) release(distant)
    }
    assets.clear()
    renderer.dispose()
  }
  return { garage, orbit: inspection.orbit, zoom: inspection.zoom, ready, render, resize, dispose }
}
