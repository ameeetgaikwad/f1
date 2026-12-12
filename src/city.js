import * as T from 'three'
import { Batch } from './venue-batch.js'
import { paint } from './road.js'
import { locate, sample, LENGTH } from './track.js'
export function city(scene) {
  let seed = 3215
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const blocks = new Batch(),
    glass = new Batch(),
    trees = new Batch(),
    detail = new Batch()
  const water = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#126680'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 26000; i++) {
      c.fillStyle = pick(['#062f4c55', '#48baa731', '#0c434c55', '#9edade36', '#85cbeb2b'])
      const x = rnd() * 512,
        y = rnd() * 512
      c.fillRect(x, y, 3 + rnd() * 22, 1 + rnd() * 2)
      if (rnd() < 0.014) {
        c.fillStyle = '#e3fef9c9'
        c.fillRect(x, y, 4 + rnd() * 8, 1.7)
      }
    }
  })
  water.repeat.set(72, 180)
  const sea = new T.Mesh(new T.PlaneGeometry(5000, 5000), new T.MeshBasicMaterial({ map: water }))
  sea.position.y = -2.2
  sea.rotation.x = -Math.PI / 2
  scene.add(sea)
  const facade = paint(1024, 1024, (c) => {
    c.fillStyle = '#fbf8f3'
    c.fillRect(0, 0, 1024, 1024)
    for (let row = 0; row < 8; row++)
      for (let col = 0; col < 8; col++) {
        c.save()
        c.translate(col * 128, row * 128)
        c.fillStyle = '#95887b'
        c.fillRect(9, 8, 111, 116)
        const g = c.createLinearGradient(0, 0, 10, 128)
        g.addColorStop(0, pick(['#7191a1', '#667379', '#384958', '#557187']))
        g.addColorStop(0.8, pick(['#c7c7b9', '#4a5457', '#192738', '#76909c']))
        c.fillStyle = g
        c.fillRect(13, 10, 106, 112)
        c.fillStyle = '#1b2534aa'
        c.fillRect(12, 10, 106, 19)
        c.fillStyle = '#f5eada99'
        c.fillRect(14, 11, rnd() * 39, 107)
        if (rnd() < 0.22) {
          c.fillStyle = '#ece9e1'
          c.fillRect(13, 10, 105, 80 * rnd() + 35)
        }
        c.fillStyle = '#e1ddd0'
        c.fillRect(62, 10, 5, 112)
        c.fillStyle = '#2a34376b'
        c.fillRect(0, 86, 128, 41)
        c.fillStyle = '#e7e4dc'
        c.fillRect(0, 85, 128, 3)
        for (let x = 0; x < 128; x += 11) c.fillRect(x, 86, 1.5, 38)
        c.restore()
      }
  })
  const stone = [0xfff8ed, 0xebb790, 0xe0cfbf, 0xeec8a0, 0xf8eddb, 0xd8b8ac, 0xe3c5a0, 0xc0c5c4]
  const road = Array.from({ length: Math.ceil(LENGTH / 5) }, (_, i) => sample(5 * i))
  const occupied = []
  function place(x, z, r) {
    if (
      road.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < (r + 8.2) ** 2) ||
      occupied.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < (0.78 * (r + p.r)) ** 2)
    )
      return false
    occupied.push({ x, z, r })
    return true
  }
  function hotel(x, z, w, d, base, floors, angle, near) {
    const c = Math.cos(angle),
      u = Math.sin(angle)
    const pp = (a, b, h) => [x + c * a - u * b, base + h, z + u * a + c * b]
    const col = pick(stone),
      roof = pick([0x964d39, 0xb57753, col, col, 0xcabeb2])
    const h = 3.22 * floors
    const rect = (a, b, dx, dz, y, top, color) => {
      const points = [
        [a - dx, b - dz],
        [a - dx, b + dz],
        [a + dx, b + dz],
        [a + dx, b - dz],
      ]
      for (let i = 0; i < 4; i++) {
        const l = points[i],
          r = points[(i + 1) % 4]
        blocks.quad(pp(...l, y), pp(...r, y), pp(...r, top), pp(...l, top), color)
      }
      blocks.quad(...points.map((v) => pp(...v, top)), color)
    }
    rect(0, 0, w, d, -base - 3, h, col)
    rect(0, 0, w + 0.48, d + 0.48, h, h + 1.2, roof)
    rect(w * 0.2, -d * 0.4, w * 0.46, d * 0.42, h + 1, h + 2 + rnd() * 2, col)
    for (const sign of [-1, 1]) {
      const q = sign * (d + 0.06),
        v = sign * (w + 0.06)
      glass.quad(pp(-w + 0.6, q, 0.5), pp(w - 0.6, q, 0.5), pp(w - 0.6, q, h), pp(-w + 0.6, q, h), col, [
        0,
        0,
        Math.round(w * 0.68) / 8,
        floors / 8,
      ])
      glass.quad(pp(v, -d + 0.6, 0.5), pp(v, d - 0.6, 0.5), pp(v, d - 0.6, h), pp(v, -d + 0.6, h), col, [
        0,
        0,
        Math.round(d * 0.68) / 8,
        floors / 8,
      ])
      if (near) {
        for (let j = 1; j < floors; j++) {
          const y = 3.22 * j,
            edge = q + sign * 1.2
          blocks.quad(pp(-w, q, y), pp(-w, edge, y), pp(w, edge, y), pp(w, q, y), col)
          blocks.quad(pp(-w, edge, y), pp(-w, edge, y + 0.42), pp(w, edge, y + 0.42), pp(w, edge, y), col)
          if (rnd() < 0.21)
            blocks.quad(
              pp(-w * 0.5, q, y + 2.8),
              pp(w * 0.5, q, y + 2.8),
              pp(w * 0.5, edge, y + 2.3),
              pp(-w * 0.5, edge, y + 2.3),
              pick([0xc94836, 0x215b54, 0xe8d1b9]),
            )
        }
      }
    }
  }
  for (let s = 128; s < LENGTH - 145; s += 12 + rnd() * 9) {
    for (const side of [-1, 1]) {
      if ((side === -1 && s > 1430 && s < 2950) || (side === 1 && s > 300 && s < 635)) continue
      const w = 5 + rnd() * 8,
        d = 5 + rnd() * 5
      const p = locate(s, side * (11 + Math.hypot(w, d) + rnd() * 6))
      if (place(p.x, p.z, Math.hypot(w, d)))
        hotel(p.x, p.z, w, d, p.y, 5 + Math.floor(rnd() * 10), p.angle + Math.PI / 2, true)
    }
  }
  for (let i = 0; i < 930; i++) {
    const x = -410 + rnd() * 1210,
      z = -1120 + rnd() * 1610
    if (
      (z > -230 && x > Math.max(47, 95 + z * 0.45) && z < 290) ||
      (z > -560 && x > 655) ||
      (z > -310 && x > 508) ||
      (z > 285 && x > 295)
    )
      continue
    const w = 7 + rnd() * 16,
      d = 8 + rnd() * 11
    if (place(x, z, Math.hypot(w, d)))
      hotel(
        x,
        z,
        w,
        d,
        Math.max(0, (-z + x * 0.24 - 100) * 0.105 - x * 0.03, -x * 0.24),
        4 + Math.floor(rnd() * 14),
        Math.round(rnd() * 4) * 0.32,
        false,
      )
  }
  // Fan palms set against the limestone apartment blocks.
  function palm(p) {
    const h = 6 + 6 * rnd(),
      top = [p.x + 0.37, p.y + h, p.z + 0.32]
    trees.beam([p.x, p.y - 0.4, p.z], top, 0.32, 0x79604b)
    for (let i = 0; i < 18; i++) {
      const a = i * 2.4,
        l = 1.7 + rnd() * 2.5,
        k = rnd() * 2.45
      const f = (t, b) => [
        top[0] + Math.cos(a) * l * t + Math.sin(a) * b,
        top[1] + Math.sin(t * 2.9) * 1.3 + t * (k - 1.6),
        top[2] + Math.sin(a) * l * t - Math.cos(a) * b,
      ]
      const color = pick([0x405621, 0x587e29, 0x7a9333, 0x314e25, 0x385c28])
      for (let j = 0; j < 6; j++) {
        const t = j / 6,
          e = t + 1 / 6,
          w = Math.sin(t * Math.PI) * 0.35
        trees.quad(f(t, -w), f(t, w), f(e, w * 0.9), f(e, -w * 0.9), color)
      }
    }
  }
  for (let s = 112; s < LENGTH - 90; s += 16 + rnd() * 13) {
    if (s >= 1480 && s <= 1820) continue
    const side = s > 2050 && s < 2980 ? 1 : rnd() > 0.5 ? 1 : -1
    const p = locate(s, side * 8.85)
    if (rnd() < 0.62 && !road.some((v) => Math.hypot(v.x - p.x, v.z - p.z) < 8)) palm(p)
    const a = locate(s, -side * 7.44),
      b = locate(s, -side * 7.44, 6.9),
      c = locate(s, -side * 5.52, 7.5)
    detail.beam([a.x, a.y, a.z], [b.x, b.y, b.z], 0.107, 0x46515b)
    detail.beam([b.x, b.y, b.z], [c.x, c.y, c.z], 0.095, 0x46515b)
    detail.box(c.x, c.y, c.z, 0.76, 0.15, 0.43, 0x9ba5a7)
  }
  const common = { vertexColors: true, side: T.DoubleSide }
  blocks.build(scene, new T.MeshLambertMaterial(common))
  glass.build(scene, new T.MeshLambertMaterial({ ...common, map: facade }), false)
  trees.build(scene, new T.MeshLambertMaterial(common))
  detail.build(scene, new T.MeshLambertMaterial(common), false)
}
