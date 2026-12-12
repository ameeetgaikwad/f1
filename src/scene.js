import * as T from 'three'
import { addRoad } from './road.js'
import { addMarina } from './marina.js'
import { city } from './city.js'
import { addVenue } from './venue.js'
import { createCar } from './car.js'
import { drivers } from './roster.js'
import { locate, sample, wrap, LENGTH } from './track.js'
const V = T.Vector3
const mobile = matchMedia('(pointer:coarse)').matches
export async function makeScene(canvas) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(38, 1, 0.05, 1400)
  const load = new T.TextureLoader()
  const [sky, road, norm] = await Promise.all(
    ['/sky.jpg', '/asphalt.jpg', '/normal.jpg'].map((s) => load.loadAsync(s)),
  )
  sky.mapping = T.EquirectangularReflectionMapping
  sky.colorSpace = road.colorSpace = T.SRGBColorSpace
  // Only the skyline is visible over the sea. Fog the lower part of the
  // panorama into the horizon so the photographed field stays below the city.
  const skyShell = new T.Mesh(
    new T.SphereGeometry(1070, 64, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { pano: { value: sky } },
      vertexShader: `
 varying vec3 vPosition;
 void main(){vPosition=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: `
 varying vec3 vPosition;
 uniform sampler2D pano;
 void main(){
 vec3 n=normalize(vPosition);
 float hill=smoothstep(-.18,.48,-n.x-n.z*.45);
 vec2 uv=vec2(atan(n.z,n.x)/6.283185+.95,asin(n.y)/3.14159+.50);
 vec3 photo=texture2D(pano,vec2(fract(uv.x),uv.y)).rgb;
 vec3 cloud=texture2D(pano,vec2(fract(uv.x),min(1.,uv.y+.155))).rgb;
 vec3 haze=vec3(.62,.775,.94);
 vec3 coast=mix(haze,cloud,smoothstep(.0,.34,n.y));
 vec3 city=mix(haze,photo,.74*smoothstep(-.028,.08,n.y));
 vec3 rgb=mix(coast,city,hill);
 float sun=pow(max(0.,dot(n,normalize(vec3(-.50,.85,-.5)))),55.);
 gl_FragColor=vec4(rgb+sun*vec3(1.,.87,.7),1.);
 #include <colorspace_fragment>
 }`,
    }),
  )
  scene.add(skyShell)

  scene.environment = sky
  scene.environmentRotation.y = 2.2
  scene.environmentIntensity = 0.73
  scene.fog = new T.FogExp2(0xb9d1dd, 0.0021)
  const hemi = new T.HemisphereLight(0xe0eeff, 0xc4b4a0, 1.42)
  const sun = new T.DirectionalLight(0xffecd4, 3.32)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -27, right: 27, top: 27, bottom: -27, near: 2, far: 180 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.016
  sun.shadow.bias = -0.00016
  sun.shadow.radius = 2
  scene.add(hemi, sun, sun.target)
  addRoad(scene, road, norm)
  const venue = addVenue(scene)
  city(scene)
  addMarina(scene)
  const player = createCar(drivers[0].color, drivers[0].num)
  scene.add(player)
  const others = []
  let selected = 0,
    inCar = false,
    wasMenu = false,
    lastView = -1,
    lagAngle = 0,
    zoom = 0
  let width = 0,
    height = 0
  const anchor = new V(),
    target = new V(),
    offset = new V()
  function move(model, c, dt) {
    const p = locate(c.s, c.d),
      angle = p.angle + c.hdg
    const pitch = Math.atan((sample(c.s + 1.5).y - sample(c.s - 1.5).y) / 3)
    model.rotation.set(pitch, -angle, 0, 'YXZ')
    model.position.set(p.x, p.y + 0.006, p.z)
    model.userData.update(c.v, c.steer, c.brake, dt)
    return { angle, pitch }
  }
  function livery(model, index) {
    if (model.userData.driver === index) return
    const d = drivers[index]
    model.userData.setLivery(d.color, d.num)
    model.userData.driver = index
  }
  function draw({ driver, car, cars, view = 0, dt, time, lights = 0, angleOffset = 0 }) {
    const menu = !car
    const changed = menu !== wasMenu || view !== lastView
    const W = canvas.clientWidth,
      H = canvas.clientHeight
    if (W !== width || H !== height || changed) {
      width = W
      height = H
      camera.clearViewOffset()
      camera.aspect = W / H
      renderer.setPixelRatio(
        Math.min(devicePixelRatio, Math.sqrt((mobile ? 1.25e6 : 2.6e6) / (W * H)), mobile ? 2 : 1.8),
      )
      renderer.setSize(W, H, false)
    }
    if (driver !== selected) {
      livery(player, driver)
      selected = driver
    }
    if (inCar !== (!menu && view === 1)) {
      inCar = !inCar
      player.userData.setCockpit(inCar)
    }
    venue.setLights(lights)
    for (const item of others) if (item) item.visible = false
    if (!menu) {
      for (const other of cars) {
        if (
          other.i === car.i ||
          other.finish ||
          Math.abs(wrap(other.s - car.s + LENGTH / 2) - LENGTH / 2) > 310
        )
          continue
        const n = other.i
        if (!others[n]) {
          const { color, num } = drivers[other.driver]
          const model = createCar(color, num, false)
          model.userData.driver = other.driver
          others[n] = model
          scene.add(model)
        }
        const rival = others[n]
        rival.visible = true
        livery(rival, other.driver)
        move(rival, other, dt)
      }
    }

    if (menu) {
      const portrait = W / H < 0.96
      const pose = { s: 2350, d: 0, v: 0, hdg: Math.PI, steer: 0, brake: 0 }
      move(player, pose, dt)
      const a = -0.8 + Math.sin(time * 0.16) * 0.095 + angleOffset
      const distance = 6.5
      camera.position
        .set(Math.sin(a) * distance, 1.34 + 0.1 * Math.sin(time * 0.25), -Math.cos(a) * distance)
        .applyQuaternion(player.quaternion)
        .add(player.position)
      target.set(0, 0.46, -0.4).applyQuaternion(player.quaternion).add(player.position)
      camera.fov = (2 * Math.atan((portrait ? 3.12 : 4.42) / distance / camera.aspect) * 180) / Math.PI
      camera.setViewOffset(W, H, portrait ? 0 : -W * 0.158, portrait ? H * 0.136 : -H * 0.025, W, H)
      camera.near = 0.1
    } else {
      const { angle, pitch } = move(player, car, dt)
      const p = player.position
      if (changed || Math.abs(Math.sin((angle - lagAngle) / 2)) > 0.48) lagAngle = angle
      const delta = angle - lagAngle
      lagAngle += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 10))
      const a = lagAngle
      camera.near = view === 1 ? 0.018 : 0.06
      if (view === 1) {
        camera.fov = 74
        camera.position.copy(p).add(offset.set(0, 0.806, 0.03).applyQuaternion(player.quaternion))
        target.copy(p).add(offset.set(0, 0.49, -14).applyQuaternion(player.quaternion))
      } else {
        const distance = view === 2 ? 4.3 : 7.55
        zoom += (car.v / 95 - zoom) * (1 - Math.exp(-3 * dt))
        camera.fov = (view === 2 ? 62 : 52) + zoom * 10 + (camera.aspect < 1 ? 12 : 0)
        camera.position.set(
          p.x - Math.sin(a) * distance,
          p.y + (view === 2 ? 1.53 : 2.9) - pitch * distance,
          p.z + Math.cos(a) * distance,
        )
        // Stay on the circuit side of the fence after a spin or a tight turn.
        const back = locate(car.s - distance * Math.cos(car.hdg))
        const dx = camera.position.x - back.x,
          dz = camera.position.z - back.z
        const off = dx * Math.cos(back.angle) + dz * Math.sin(back.angle)
        const excess = off - T.MathUtils.clamp(off, -6.57, 6.57)
        camera.position.x -= Math.cos(back.angle) * excess
        camera.position.z -= Math.sin(back.angle) * excess
        const h = angle + Math.atan2(Math.sin(a - angle), Math.cos(a - angle)) * 0.44
        target.set(p.x + Math.sin(h) * 10, p.y + 0.18 + pitch * 10, p.z - Math.cos(h) * 10)
      }
    }
    camera.lookAt(target)
    camera.updateProjectionMatrix()
    anchor.copy(player.position)
    sun.position.copy(anchor).add(offset.set(40, 62, -47))
    sun.target.position.copy(anchor)
    const tunnel = car && wrap(car.s) > 1492 && wrap(car.s) < 1806
    hemi.intensity = tunnel ? 1.7 : 1.42
    sun.intensity = tunnel ? 0.25 : 3.32
    scene.environmentIntensity = tunnel ? 0.28 : 0.73
    skyShell.position.copy(camera.position)
    renderer.render(scene, camera)
    wasMenu = menu
    lastView = view
  }
  return { draw }
}
