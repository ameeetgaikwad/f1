import * as T from 'three'
import { cleanName } from '../net/driver-name.js'
import { locate, sample } from '../circuit/track.js'

export function place(root, car) {
  const p = locate(car.s, car.d, 0.006)
  const pitch = Math.atan((sample(car.s + 1.5).y - sample(car.s - 1.5).y) / 3)
  root.rotation.set(pitch, -(p.angle + car.hdg), 0, 'YXZ')
  root.position.set(p.x, p.y, p.z)
}

function plate() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 112
  const ctx = canvas.getContext('2d')
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const face = new T.Mesh(new T.PlaneGeometry(0.5, 0.11), new T.MeshBasicMaterial({ map, toneMapped: false }))
  face.position.z = 0.003
  let last = Symbol()
  function write(name) {
    if (name === last) return
    last = name
    ctx.fillStyle = '#101621'
    ctx.fillRect(0, 0, 512, 112)
    ctx.fillStyle = '#fafaf3'
    ctx.fillRect(6, 6, 500, 100)
    ctx.fillStyle = '#101621'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 92px sans-serif'
    ctx.fillText(cleanName(name) || 'Driver', 256, 60, 474)
    map.needsUpdate = true
  }
  return { face, write }
}

// One soft lens texture for every light on every car. The planes face out
// from the authored mounts so they disappear from behind the bodywork.
export function lensTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  glow.addColorStop(0, 'white')
  glow.addColorStop(0.31, '#fffffffa')
  glow.addColorStop(0.53, '#ffffff55')
  glow.addColorStop(1, '#ffffff00')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 64, 64)
  return new T.CanvasTexture(canvas)
}

function lamps(model, prefix, color, map) {
  const material = new T.MeshBasicMaterial({
    color,
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
  const lens = new T.Mesh(new T.PlaneGeometry(0.5, 0.21), material)
  lens.position.z = 0.012
  model.getObjectByName(prefix + 'L')?.add(lens)
  model.getObjectByName(prefix + 'R')?.add(lens.clone())
  return lens
}

// A low-detail silhouette keeps distant cars cheap and approaching traffic
// visible on a cold start or a failed download. Never shown in the garage.
export function traffic(color) {
  const shape = new T.Group()
  const roof = new T.BoxGeometry(1.63, 0.57, 2.98)
  const points = roof.attributes.position
  for (let i = 0; i < points.count; i++) {
    if (points.getY(i) <= 0) continue
    points.setX(i, 0.84 * points.getX(i))
    points.setZ(i, 0.7 * points.getZ(i) + 0.21)
  }
  roof.computeVertexNormals()
  roof.translate(0, 1.23, 0.18)
  const body = new T.BoxGeometry(1.76, 0.83, 4).translate(0, 0.54, 0)
  shape.add(new T.Mesh(body, new T.MeshStandardMaterial({ color })))
  shape.add(new T.Mesh(roof, new T.MeshStandardMaterial({ color: 0x21313f })))
  return shape
}

// Geometry, paint and images belong to the cached GLB. Transforms, glass
// visibility, lamps and plates belong to one seat, even for identical cars.
export function vehicle(source, glow, distant) {
  const model = source.clone()
  const root = new T.Group()
  root.add(model)
  const shade = new T.Mesh(
    new T.PlaneGeometry(3.12, 6),
    new T.MeshBasicMaterial({
      color: 0x070b12,
      map: glow,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  )
  shade.rotation.x = -Math.PI / 2
  shade.position.y = 0.008
  root.add(shade)
  if (distant) {
    return {
      source,
      root,
      cabin: new T.Vector3(0.35, 1.2, 0),
      chase: new T.Vector3(0, 2.85, 6.7),
      update(car, inside) {
        model.visible = !inside
      },
      dispose() {
        root.removeFromParent()
        shade.geometry.dispose()
        shade.material.dispose()
      },
    }
  }
  const glass = []
  model.traverse((part) => {
    if (!part.isMesh) return
    const mat = part.material
    const clear = (mat.transparent && mat.opacity < 1) || mat.transmission > 0
    if (clear && part.visible) glass.push(part)
    part.castShadow = !clear
    part.receiveShadow = true
  })

  function anchor(name, fallback) {
    return model.getObjectByName(name)?.getWorldPosition(new T.Vector3()) ?? fallback
  }
  const cabin = anchor('CameraCabin', new T.Vector3(0.35, 1.2, 0))
  const chase = anchor('CameraChase', new T.Vector3(0, 2.85, 6.7))
  const wheels = ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'].map((name) => model.getObjectByName(name))
  const radius = T.MathUtils.clamp(anchor('WheelFL', new T.Vector3(0, 0.31, 0)).y, 0.2, 0.5)
  const steering = model.getObjectByName('SteeringWheel')
  const rest = steering?.quaternion.clone()
  const front = lamps(model, 'Headlight', 0xfff9df, glow)
  const rear = lamps(model, 'BrakeLight', 0xff1610, glow)
  const { face, write } = plate()
  model.getObjectByName('PlateFront')?.add(face)
  model.getObjectByName('PlateRear')?.add(face.clone())

  let spin = 0
  function update(car, inside, dt) {
    for (const pane of glass) pane.visible = !inside
    write(car.name)
    front.material.visible = Boolean(car.headlights)
    rear.material.visible = car.brake > 0.02 || Boolean(car.headlights)
    rear.material.opacity = car.brake > 0.02 ? 1 : 0.32
    const steer = car.steer || 0
    spin = (spin - ((car.v || 0) * dt) / radius) % (2 * Math.PI)
    for (let i = 0; i < wheels.length; i++) {
      wheels[i]?.rotation.set(spin, i < 2 ? -steer * 0.51 : 0, 0, 'YXZ')
    }
    if (steering) {
      steering.quaternion.copy(rest)
      steering.rotateZ(-steer * 2.4)
    }
  }

  function dispose() {
    root.removeFromParent()
    face.material.map.dispose()
    for (const item of [face, front, rear, shade]) {
      item.material.dispose()
      item.geometry.dispose()
    }
  }
  return { source, root, cabin, chase, update, dispose }
}
