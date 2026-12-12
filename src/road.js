import * as T from 'three'
import { Batch } from './venue-batch.js'
import { LENGTH, TURNS, locate } from './track.js'
const vec = (s, d, h = 0) => {
  const p = locate(s, d, h)
  return [p.x, p.y, p.z]
}
const white = 0xffffff
export function paint(w, h, draw) {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  draw(el.getContext('2d'), w, h)
  const t = new T.CanvasTexture(el)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  t.wrapS = t.wrapT = T.RepeatWrapping
  return t
}
export function addRoad(scene, asphalt, normal) {
  const road = new Batch(),
    lines = new Batch(),
    sides = new Batch(),
    wall = new Batch(),
    fence = new Batch(),
    lights = new Batch(),
    tunnel = new Batch(),
    signs = new Batch(),
    ads = new Batch(),
    rubber = new Batch()
  function strip(batch, s, e, x1, x2, h1, h2, color, uv) {
    batch.quad(vec(s, x1, h1), vec(s, x2, h2), vec(e, x2, h2), vec(e, x1, h1), color, uv)
  }
  const mesh = paint(512, 256, (c) => {
    c.strokeStyle = '#344046'
    c.lineWidth = 2
    for (let i = -256; i < 780; i += 14) {
      c.beginPath()
      c.moveTo(i, 0)
      c.lineTo(i + 220, 256)
      c.moveTo(i, 0)
      c.lineTo(i - 220, 256)
      c.stroke()
    }
    c.fillStyle = '#41484b'
    c.fillRect(0, 0, 8, 256)
    c.fillRect(0, 0, 512, 6)
    c.fillRect(0, 130, 512, 4)
  })
  const rail = paint(512, 128, (c) => {
    for (let j = 0; j < 3; j++) {
      const g = c.createLinearGradient(0, j * 43, 0, j * 43 + 43)
      ;['#f2f3f4', '#929da4', '#59626a', '#eef0f2', '#b9c1c4', '#6a7177'].forEach((x, i) =>
        g.addColorStop(i * 0.2, x),
      )
      c.fillStyle = g
      c.fillRect(0, j * 43, 512, 43)
      c.fillStyle = '#444b50'
      for (let i = 0; i < 512; i += 128) c.fillRect(i + 4, j * 43 + 15, 4, 5)
    }
    c.fillStyle = '#1115'
    c.fillRect(0, 0, 4, 128)
  })
  const ad = paint(1024, 512, (c, w) => {
    const arr = [
      ['#b70a16', 'MONACO'],
      ['#122133', 'REDLINE   GP'],
      ['#f5f2ef', 'MONTE-CARLO'],
      ['#153e3e', 'RIVIERA'],
    ]
    arr.forEach(([bg, txt], i) => {
      c.fillStyle = bg
      c.fillRect(0, i * 128, w, 128)
      c.fillStyle = i === 2 ? '#c52b37' : 'white'
      c.font = 'italic 900 88px Arial'
      c.textAlign = 'center'
      c.fillText(txt, 512, i * 128 + 95)
      for (const x of [30, 924]) for (let n = 0; n < 3; n++) c.fillRect(x + n * 21, 32 + i * 128, 12, 64)
    })
  })
  const marks = paint(512, 1024, (c, w, h) => {
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * w
      const k = Math.min(1, Math.abs(x - w * 0.5) / 215)
      c.fillStyle = 'rgba(12,11,10,' + 0.006 * (1 - k) + ')'
      c.fillRect(x, 0, 3 + Math.random() * 40, h)
    }
    for (let i = 0; i < 9000; i++) {
      c.fillStyle = 'rgba(18,20,22,.08)'
      c.fillRect(Math.random() * w, Math.random() * h, Math.random() * 3, Math.random() * 9)
    }
  })
  for (let s = 0; s < LENGTH; s += 2) {
    const e = Math.min(s + 2, LENGTH),
      t = TURNS.find((t) => s >= t.s - 5 && s < t.end + 5)
    const dark = s >= 1490 && s < 1810
    const v = s / 3.8,
      u = e / 3.8
    strip(road, s, e, -7.05, 7.05, 0, 0, dark ? 0x9b938d : 0xffffff, [0, v, 3.72, u])
    for (const side of [-1, 1]) {
      const x = 7 * side
      strip(lines, s, e, side * 5.66, side * 5.8, 0.014, 0.014, dark ? 0xbdb6aa : 0xfcfaf1)
      if (t) {
        strip(lines, s, e, side * 5.82, side * 6.81, 0.025, 0.105, s % 4 ? 0xd91220 : 0xf5f2e9)
      }
      const shore = side === -1 && s > 1440 && s < 2940
      const width = shore ? 10 : Math.abs(locate(s).k) > 0.04 ? 8 : 12
      strip(sides, s, e, x, side * width, -0.06, -0.1, 0xaba69b)
      strip(sides, s, e, side * width, side * width, -0.1, -46, 0x918476)
      wall.quad(vec(s, x, 0), vec(e, x, 0), vec(e, x, 0.96), vec(s, x, 0.96), white, [s / 4, 0, e / 4, 1])
      strip(lines, s, e, x, side * 7.26, 0.96, 0.96, 0xbac2c5)
      if (!dark && !(side > 0 && (s < 110 || s > LENGTH - 75)) && !shore) {
        fence.quad(
          vec(s, x + 0.2 * side, 0.96),
          vec(e, x + 0.2 * side, 0.96),
          vec(e, x + 0.2 * side, 3.45),
          vec(s, x + 0.2 * side, 3.45),
          white,
          [s / 5, 0, e / 5, 1],
        )
      }
      if (!dark && s % 120 < 60 && !(s > 2390 && s < 2790 && side < 0)) {
        const i = (Math.floor(s / 120) + (side + 1)) % 4
        const uv =
          side < 0
            ? [s / 10, 0.75 - i * 0.25 + 0.004, e / 10, 0.998 - i * 0.25]
            : [-s / 10, 0.75 - i * 0.25 + 0.004, -e / 10, 0.998 - i * 0.25]
        const a = x - 0.02 * side
        ads.quad(vec(s, a, 0.025), vec(e, a, 0.025), vec(e, a, 0.95), vec(s, a, 0.95), white, uv)
      }
      if (dark) {
        if (side === 1 || s % 16 < 4) strip(tunnel, s, e, side * 7.2, side * 7.2, 0.8, 5.6, 0x99918a)
        if (s % 8 === 0) strip(lights, s, e, side * 4.2, side * 4.54, 5.35, 5.35, 0xffedc1)
      }
    }
    if (dark) {
      strip(tunnel, s, e, -8, 8, 5.45, 5.45, 0x6e6760)
      strip(tunnel, s, e, -8, 8, 6.5, 6.5, 0xb5aa99)
      strip(tunnel, s, e, -8, -8, 5.44, 6.51, 0xe0dace)
    }
    for (const side of [-1, 1]) {
      const d = side * 0.91 + (t?.dir || 0) * 0.32
      strip(rubber, s, e, d - 0.88, d + 0.88, 0.008, 0.008, white, [0, s / 25, 1, e / 25])
    }
  }
  for (const s of [1490, 1810])
    tunnel.quad(vec(s, -8, 5.43), vec(s, 8, 5.43), vec(s, 8, 7.24), vec(s, -8, 7.24), 0xd1c5a4)
  // The staggered start boxes line up with makeCar().
  for (let i = 0; i < 14; i++) {
    const d = i % 2 ? 2.65 : -2.65,
      s = -2 - i * 7
    strip(lines, s, s + 0.14, d - 1.38, d + 1.38, 0.018, 0.018, white)
    for (const a of [-1.38, 1.26]) strip(lines, s - 1.45, s, d + a, d + a + 0.12, 0.018, 0.018, white)
    strip(lines, s - 5.5, s - 5.37, d - 0.72, d + 0.72, 0.018, 0.018, 0xe4da43)
  }
  for (let i = -14; i < 14; i++)
    for (let j = 0; j < 2; j++)
      strip(lines, j * 0.4, j * 0.4 + 0.4, i * 0.4, i * 0.4 + 0.4, 0.02, 0.02, (i + j) % 2 ? 0x222326 : white)
  const board = paint(384, 512, (c) => {
    c.fillStyle = '#ffffff'
    c.fillRect(0, 0, 384, 512)
    c.textAlign = 'center'
    c.fillStyle = '#121316'
    c.font = '900 120px Arial'
    ;[150, 100, 50].forEach((n, i) => c.fillText(n, 192, i * 170 + 126))
  })
  for (const t of TURNS) {
    const prev = TURNS[t.n - 2]
    for (const n of [50, 100, 150]) {
      if (prev && t.s - n < prev.end) continue
      const s = t.s - n,
        d = t.dir * -7.24
      const lane = n / 150 - 1 / 3
      signs.quad(
        vec(s, d - 1.07, 2),
        vec(s, d + 1.07, 2),
        vec(s, d + 1.07, 2.98),
        vec(s, d - 1.07, 2.98),
        white,
        [0, lane + 0.01, 1, lane + 0.32],
      )
      lines.beam(vec(s, d, 0), vec(s, d, 2), 0.085, 0x485461)
    }
  }
  for (const t of [222, 624, 1002, 1454, 1904, 2258, 2768, 3190]) {
    const h = 6.4
    for (const d of [-7.55, 7.55]) sides.beam(vec(t, d, 0), vec(t, d, h), 0.33, 0x929da0)
    ads.quad(vec(t, -8, h - 0.8), vec(t, 8, h - 0.8), vec(t, 8, h + 1.35), vec(t, -8, h + 1.35), white, [
      0,
      t % 4 ? 0.754 : 0.505,
      1,
      t % 4 ? 0.997 : 0.746,
    ])
  }
  for (const map of [asphalt, normal]) {
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.anisotropy = 8
  }
  const common = { vertexColors: true, side: T.DoubleSide }
  const flat = (map) => new T.MeshLambertMaterial({ ...common, map })
  road.build(
    scene,
    new T.MeshStandardMaterial({
      ...common,
      map: asphalt,
      normalMap: normal,
      normalScale: new T.Vector2(0.65, 0.65),
      roughness: 0.78,
    }),
    false,
  )
  rubber.build(
    scene,
    new T.MeshBasicMaterial({ ...common, map: marks, transparent: true, depthWrite: false, opacity: 0.68 }),
    false,
  )
  lines.build(scene, flat(null), false)
  sides.build(scene, flat(null), false)
  wall.build(scene, flat(rail), false)
  fence.build(
    scene,
    new T.MeshLambertMaterial({ ...common, map: mesh, transparent: true, opacity: 0.75, depthWrite: false }),
    false,
  )
  tunnel.build(scene, flat(null))
  lights.build(scene, new T.MeshBasicMaterial(common), false)
  signs.build(scene, flat(board), false)
  ads.build(scene, flat(ad), false)
}
