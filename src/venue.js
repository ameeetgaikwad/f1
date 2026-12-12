import * as THREE from 'three'
import { Batch } from './venue-batch.js'

const steel = 0x8e99a4,
  white = 0xeaf0f2,
  charcoal = 0x232935,
  red = 0xe22024
function canvasMap(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function crowdMap(random) {
  return canvasMap(1024, 512, (ctx) => {
    const seats = ['#152b48', '#234475', '#174076', '#932732', '#184489']
    const shirts = [
      '#e9e4da',
      '#e12524',
      '#142538',
      '#072760',
      '#fff',
      '#354969',
      '#f4ae31',
      '#cc371d',
      '#1979d0',
      '#ea5b23',
      '#283546',
      '#eeeeea',
    ]
    const skin = ['#8c5535', '#fabe89', '#d49060', '#b1734f']
    const choose = (list) => list[Math.floor(random() * list.length)]
    for (let row = 0; row < 8; row++) {
      for (let x = 0; x < 1024; x += 32) {
        const y = (row + 1) * 64
        ctx.fillStyle = choose(seats)
        ctx.fillRect(x + 2, y - 28, 28, 28)
        if (random() < 0.055) continue
        ctx.save()
        ctx.translate(x + 14 + random() * 4, y)
        ctx.rotate((random() - 0.5) * 0.18)
        const color = choose(shirts)
        const face = choose(skin)
        const height = 36 + random() * 8
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.roundRect(-12, -height + 12, 24, height - 8, 6)
        ctx.fill()
        if (random() > 0.78) {
          ctx.strokeStyle = face
          ctx.lineWidth = 5
          ctx.beginPath()
          ctx.moveTo(8, -height + 15)
          ctx.lineTo(15, -height + 3)
          ctx.lineTo(14, -height - 10)
          ctx.stroke()
        }
        ctx.fillStyle = face
        ctx.beginPath()
        ctx.ellipse(0, -height + 6, 5.4, 7.8, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = random() < 0.45 ? choose(shirts) : '#30241c'
        ctx.beginPath()
        ctx.ellipse(-1, -height + 2, 6.8, 4.2, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#13203844'
        ctx.fillRect(-13, -height + 18, 8, height - 19)
        ctx.restore()
      }
    }
  })
}

// A shared facade texture keeps the glass, ceiling lights and shutters legible
// from the racing line without drawing the interiors of hundreds of rooms.
function facadeMap(random) {
  return canvasMap(1024, 512, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256)
    for (const [p, c] of [
      [0, '#223549'],
      [0.14, '#568099'],
      [0.41, '#9cbdce'],
      [0.48, '#bad8e2'],
      [0.52, '#405367'],
      [0.69, '#28384a'],
      [0.74, '#9aa4aa'],
      [0.78, '#354450'],
      [1, '#24384a'],
    ])
      g.addColorStop(p, c)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 1024, 256)
    ctx.fillStyle = '#1724368b'
    ctx.beginPath()
    ctx.moveTo(0, 180)
    for (let k = 0; k < 1024; k += 8) ctx.lineTo(k, 92 + Math.sin(k * 0.027) * 10 + random() * 6)
    ctx.lineTo(1024, 180)
    ctx.fill()
    for (let x = 0; x < 1024; x += 128) {
      ctx.fillStyle = '#161e2b'
      ctx.fillRect(x, 0, 6, 256)
      ctx.fillStyle = '#d3f4ff'
      ctx.fillRect(x + 6, 0, 2, 256)
      ctx.fillStyle = '#fffadd'
      ctx.fillRect(x + 30, 32, 72, 4)
      ctx.fillStyle = 'rgba(222,247,255,' + random() * 0.25 + ')'
      ctx.fillRect(x + 8, 0, 120, 256)
    }
    ctx.fillStyle = '#131d31'
    ctx.fillRect(0, 179, 1024, 5)
    ctx.fillRect(0, 248, 1024, 264)
    const garage = ctx.createLinearGradient(0, 256, 0, 512)
    garage.addColorStop(0, '#111722')
    garage.addColorStop(1, '#46505a')
    ctx.fillStyle = garage
    ctx.fillRect(0, 256, 1024, 256)
    for (let x = 0; x < 1024; x += 512) {
      ctx.fillStyle = '#929ba1'
      ctx.fillRect(x, 256, 24, 256)
      ctx.fillRect(x + 478, 256, 34, 256)
      for (let i = 0; i < 25; i++) {
        if (x === 512 && i > 3) break
        ctx.fillStyle = i < 5 ? '#434c52' : '#78818a'
        ctx.fillRect(x + 24, 256 + i * 10, 454, 8)
        ctx.fillStyle = '#d5e1e5'
        ctx.fillRect(x + 24, 256 + i * 10, 454, 1)
      }
    }
    for (let x = 566; x < 966; x += 114) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(x, 310, 81, 3)
      ctx.fillStyle = '#252936'
      ctx.fillRect(x, 414, 89, 88)
      ctx.fillStyle = '#dc2b18'
      ctx.fillRect(x, 415, 89, 12)
      for (let y = 434; y < 496; y += 10) {
        ctx.fillStyle = '#4b5864'
        ctx.fillRect(x, y, 89, 2)
      }
    }
  })
}

function sponsorMap() {
  return canvasMap(2048, 1024, (ctx) => {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const text = (label, x, y, w, h, color) => {
      ctx.save()
      ctx.fillStyle = color
      ctx.font = 'italic 1000 120px Arial, sans-serif'
      const sx = w / ctx.measureText(label).width
      ctx.translate(x, y)
      ctx.scale(sx, h / 85)
      ctx.fillText(label, 0, 4)
      ctx.restore()
    }
    const bar = (y, c) => {
      ctx.fillStyle = c
      ctx.fillRect(0, y, 2048, 256)
    }
    function chevrons(x, y, width, height, count, c) {
      ctx.fillStyle = c
      const step = width / count
      for (let i = 0; i < count; i++) {
        const px = x + i * step
        ctx.beginPath()
        ctx.moveTo(px, y + height)
        ctx.lineTo(px + 0.55 * step, y + height)
        ctx.lineTo(px + 0.55 * step + height * 0.42, y)
        ctx.lineTo(px + height * 0.42, y)
        ctx.fill()
      }
    }
    bar(0, '#151922')
    for (let x = 0; x < 2048; x += 16) {
      ctx.fillStyle = '#14171f'
      ctx.fillRect(x, 0, 4, 256)
    }
    chevrons(-100, 0, 450, 256, 10, '#e81720')
    chevrons(1600, 0, 450, 256, 10, '#e81720')
    text('REDLINE', 875, 127, 771, 139, '#fff')
    text('GP', 1423, 127, 264, 139, '#ff2a1e')
    bar(256, '#b9121d')
    for (let x = 0; x < 2048; x += 1024) {
      chevrons(x + 60, 311, 134, 144, 3, '#fff')
      text('REDLINE GP', 625 + x, 383, 660, 134, '#fff')
    }
    bar(512, '#eaf0f3')
    for (let x = 0; x < 2048; x += 1024) {
      text('MONACO', x + 494, 634, 780, 147, '#182432')
      ;['#bf101c', '#bf101c', '#bf101c'].forEach((c, n) => {
        ctx.fillStyle = c
        ctx.fillRect(x + 112 + n * 255, 725, 255, 13)
      })
    }
    bar(768, '#182432')
    text('MONACO   /   PADDOCK  CLUB', 1024, 896, 1830, 124, '#eee')
  })
}

const band = (n) => [0.001, 0.75 - 0.25 * n + 0.002, 0.999, 1 - 0.25 * n - 0.002]

function grandstand(body, signs, spectators, random) {
  const start = -98,
    size = 20,
    bays = 8,
    end = start + size * bays
  const run = size * bays
  const center = (start + end) / 2
  body.box(-16, 1.55, center, 1, 3.1, run, 0x83868a)
  body.box(-16, 3.1, center, 1.15, 0.14, run, 0xe7e7e4)
  body.box(-34, 0.5, center, 1, 20, run, 0x495461)
  body.box(-27, 1.6, center, 19, 3.2, run, 0x6c7680)
  for (let row = 0; row < 20; row++) {
    const x = -17 - 0.88 * row
    const y = 3.2 + row * 0.48
    body.box(x, y - 0.25, center, 0.904, 0.5, run, row % 4 === 0 ? 0x778194 : 0x44526a)
    for (let n = 0; n < bays; n++) {
      const z = start + n * size + 1.25
      const v = Math.floor(random() * 8) / 8
      const tint = row > 11 ? 0xb6c2d0 : row > 7 ? 0xd6deea : 0xffffff
      spectators.quad([x, y, z + 17.5], [x, y, z], [x, y + 1.15, z], [x, y + 1.15, z + 17.5], tint, [
        0.001,
        v + 0.004,
        0.999,
        v + 0.122,
      ])
    }
  }
  body.box(-35, 13.85, center, 3, 2.7, run, 0x404c59)
  body.box(-35, 15.25, center, 3.3, 0.1, run, white)
  body.box(-35, 12.93, center, 3.3, 0.12, run, white)
  for (let y of [3.8, 4.2, 13.25]) body.box(y > 10 ? -33.4 : -15.64, y, center, 0.07, 0.085, run, steel)
  for (let z = start; z < end; z += 2.5) body.box(-15.64, 3.65, z, 0.066, 1.1, 0.066, steel)

  // Cantilever canopy with tension cables and raised, ribbed shell segments.
  for (let i = 0; i <= bays; i++) {
    const z = start + i * size
    const apex = [-36, 23, z]
    body.beam([-36, 0, z], apex, 0.54, white)
    body.beam([-35.9, 16.5, z], [-23, 17.15, z], 0.28, steel)
    body.beam([-35.8, 13, z], [-26, 16.8, z], 0.32, white)
    body.beam([-36, 16.4, z], [-42, 17.7, z], 0.42, steel)
    for (let x of [-42, -27, -23]) body.beam(apex, [x, 17.25, z], 0.072, 0x656e73)
    body.box(-36, 23.7, z, 0.65, 0.7, 0.65, red)
    if (i === bays) continue
    if (i % 2 === 0) addFlag(body, -15.9, 3.2, z + 1, i / 2)

    for (let j = 0; j < 5; j++) {
      const t = j / 5,
        u = (j + 1) / 5
      const a = z + t * size,
        b = z + u * size
      const hA = Math.sin(Math.PI * t) * 1.2
      const hB = Math.sin(Math.PI * u) * 1.2
      const lip = (x) => 17.32 + Math.abs(x + 36) * 0.018
      for (const [x1, x2] of [
        [-42, -36],
        [-36, -23],
      ]) {
        body.quad(
          [x1, lip(x1) + hA, a],
          [x1, lip(x1) + hB, b],
          [x2, lip(x2) + hB, b],
          [x2, lip(x2) + hA, a],
          0xc9d3d9,
        )
        body.beam([x1, lip(x1) + hA, a], [x2, lip(x2) + hA, a], 0.113, 0xf4f5f4)
      }
      body.quad(
        [-23, lip(-23) + hA - 0.6, a],
        [-23, lip(-23) + hB - 0.6, b],
        [-23, lip(-23) + hB, b],
        [-23, lip(-23) + hA, a],
        white,
      )
      body.beam([-23, lip(-23) + hA - 0.6, a], [-23, lip(-23) + hB - 0.6, b], 0.137, red)
    }
    const x = -15.47
    signs.quad(
      [x, 1.3, z + size],
      [x, 1.3, z],
      [x, 3, z],
      [x, 3, z + size],
      0xffffff,
      band(i % 3 === 2 ? 2 : 1),
    )
    if (i % 2 === 0) {
      const posts = [-16.7, 3.45, z]
      body.beam(posts, [-33.8, 12.78, z], 0.075, steel)
      body.beam([-16.7, 4.24, z], [-33.8, 13.57, z], 0.075, steel)
    }
  }
  for (let z of [start - 0.1, end + 0.1]) {
    body.quad([-16, 0, z], [-35, 0, z], [-35, 13, z], [-16, 3.1, z], steel)
    body.beam([-16, 3.18, z], [-35, 13.12, z], 0.18, white)
    body.beam([-16, 4.02, z], [-35, 13.96, z], 0.09, steel)
  }
}

function addFlag(batch, x, y, z, number) {
  const colors = number % 4 === 1 ? [0x142970, white, 0xdf2934] : [0x086d49, white, 0xe01e2b]
  batch.box(x, y + 1.84, z, 0.067, 3.7, 0.067, steel)
  const p = (t, h) => [x + Math.sin(t * 6.2832 + number) * 0.32 * t, y + 3.6 + h - 0.27 * t, z + 2.3 * t]
  for (let k = 0; k < 9; k++) {
    const a = k / 9,
      b = (k + 1) / 9
    if (number % 2 === 0) {
      for (let n = 0; n < 2; n++)
        batch.quad(
          p(a, -n * 0.7),
          p(b, -n * 0.7),
          p(b, -(n + 1) * 0.7),
          p(a, -(n + 1) * 0.7),
          n === 0 ? red : white,
        )
    } else {
      batch.quad(p(a, 0), p(b, 0), p(b, -1.4), p(a, -1.4), colors[Math.floor(k / 3)])
    }
  }
}

function pits(body, signs, glazing) {
  const start = -100,
    size = 13.5,
    bays = 12
  const length = bays * size
  const center = start + length / 2
  body.box(20, -0.039, center, 16.8, 0.139, length, 0x717679)
  for (const x of [12.4, 18.7, 19.8, 25]) body.box(x, 0.065, center, 0.145, 0.01, length, white)
  body.box(19.25, 0.068, center, 0.87, 0.013, length, 0xb92b2c)
  body.box(37.7, 5.25, center, 18, 10.5, length, 0x47545e)
  body.box(35, 4.55, center, 22.3, 0.45, length + 0.1, 0xbac0c8)
  body.box(35, 4.85, center, 22.1, 0.18, length, red)
  body.box(35, 8.91, center, 22.3, 0.45, length + 0.1, white)
  body.box(35, 12.72, center, 22.3, 0.53, length + 0.1, white)
  for (let y of [5.41, 5.92, 9.63, 10.12]) body.box(24.1, y, center, 0.05, 0.065, length, steel)

  for (let i = 0; i < bays; i++) {
    const a = start + size * i,
      b = a + size
    // The harbour section passes directly behind the pit building.
    const wall = 46.84
    for (const y of [4.8, 9.04]) {
      glazing.quad(
        [wall, y, b],
        [wall, y, a],
        [wall, y + 3.56, a],
        [wall, y + 3.56, b],
        0xffffff,
        [0, 0.505, 1, 0.997],
      )
      body.box(46.17, y, b - size / 2, 2.02, 0.39, size, white)
    }
    body.box(46.83, 6.42, a, 1, 12.84, 0.45, steel)
    signs.quad([47, 11.39, b], [47, 11.39, a], [47, 12.93, a], [47, 12.93, b], 0xffffff, band((i % 2) + 1))
    body.box(28.27, 2.14, a, 0.88, 4.3, 0.48, white)
    body.box(24.16, 8.92, a, 0.22, 7.96, 0.2, 0xced6da)
    body.box(28.48, 8.94, a, 0.35, 7.96, 0.32, white)
    for (let n = 0; n < 7; n++)
      for (let y of [5.47, 9.64]) body.box(24.1, y, a + n * 2, 0.048, 1.17, 0.048, steel)

    const panel = (batch, x, y, h, uv, tint = 0xffffff) =>
      batch.quad([x, y, a], [x, y, b], [x, y + h, b], [x, y + h, a], tint, uv)
    panel(glazing, 28.58, 0, 4.31, [0, 0.004, 1, 0.493])
    for (const y of [4.89, 9.07]) panel(glazing, 28.54, y, 3.83, [0, 0.505, 1, 0.997])
    panel(signs, 23.79, 11.46, 1.49, band(i % 4 === 1 ? 3 : i % 4 === 3 ? 1 : 2))
    if (i % 2 === 0) {
      // Cantilevered arcs above the hospitality terraces.
      body.box(35, 14.43, a + 14, 18.6, 2.88, 25.56, 0x242c37)
      glazing.quad(
        [25.63, 13, a + 1],
        [25.63, 13, b + 13],
        [25.63, 15.76, b + 13],
        [25.63, 15.76, a + 1],
        0xffffff,
        [0, 0.506, 1, 0.994],
      )
      for (let n = 0; n < 7; n++) {
        const p = (t) => [21.5 + 1.3 * t * t, 16.22 + 0.89 * (1 - t * t), a + 14 + 13.9 * t]
        const head = p((2 * n) / 7 - 1),
          tail = p((2 * (n + 1)) / 7 - 1)
        body.quad(head, tail, [46, 15.8, tail[2]], [46, 15.8, head[2]], white)
        body.beam(head, tail, 0.36, white)
        body.beam([head[0], head[1] - 0.24, head[2]], [tail[0], tail[1] - 0.24, tail[2]], 0.164, red)
        body.beam(head, [46, 15.8, head[2]], 0.11, steel)
      }
      addFlag(body, 25.6, 17, a + 14, i / 2)
    }

    // Team pit boxes and articulated equipment gantries.
    const c = a + size / 2
    const accent = [0x09b9a4, 0xd91d22, 0xff821a, 0x0b2868, 0x1d6955, 0x1884d4, 0x553c9c, white][i % 8]
    for (const z of [c - 3, c + 3]) {
      body.box(22, 0.067, z, 3.6, 0.016, 0.11, white)
      body.box(22, 0.076, z, 0.35, 0.016, 0.35, accent)
      body.box(25.4, 0.58, z, 1.22, 1.1, 1.76, 0x292f38)
      body.box(25.4, 1.02, z, 1.24, 0.22, 1.78, accent)
    }
    body.box(20.27, 0.068, c, 0.08, 0.014, 5.96, white)
    body.beam([26.7, 0.12, c - 4], [26.7, 3.47, c - 4], 0.225, charcoal)
    body.beam([26.7, 3.47, c - 4], [21.1, 3.47, c - 4], 0.18, steel)
    body.box(21.23, 3.15, c - 4, 0.9, 0.57, 0.9, accent)
  }
}

function bridge(body, signs, lamps) {
  const z = -18
  body.box(0, 7.6, z, 16.6, 2.94, 1.9, charcoal)
  for (let x of [-7.8, 7.8]) {
    body.box(x, 3.4, z, 1.2, 6.8, 1.75, 0x313640)
    body.box(x, 2.65, z, 1.22, 0.413, 1.82, red)
    body.beam([x, 3.82, z], [x - Math.sign(x) * 2.4, 6.9, z], 0.63, steel, 1.5)
  }
  for (let direction of [1, -1]) {
    const x = 8.3 * direction,
      face = z + 0.961 * direction
    signs.quad([-x, 6.12, face], [x, 6.12, face], [x, 9.08, face], [-x, 9.08, face], 0xffffff, band(0))
    body.box(0, 6.12, face, 16.6, 0.088, 0.14, red)
    body.box(0, 9.08, face, 16.6, 0.09, 0.14, white)
  }
  for (let n = 0; n < 5; n++) {
    const x = 1.1 * (n - 2)
    body.box(x, 5.5, z + 0.37, 0.98, 1.64, 0.62, 0x12161a)
    for (let h of [5.14, 5.81]) {
      body.box(x, h + 0.336, z + 0.8, 0.77, 0.081, 0.42, charcoal)
      body.box(x, h, z + 0.725, 0.69, 0.677, 0.135, 0x080a0d)
      const led = lamps[n]
      for (let k = 0; k < 12; k++) {
        const p = (r, t) => [
          x + Math.cos((t * Math.PI) / 6) * r,
          h + Math.sin((t * Math.PI) / 6) * r,
          z + 0.8,
        ]
        led.quad(p(0.286, k), p(0.286, k + 1), p(0.028, k + 1), p(0.028, k), 0xffffff)
      }
    }
  }
  // Safety rail and angled floodlight brackets along the top.
  for (let n = -8; n <= 8; n += 2) {
    body.box(n, 9.56, z, 0.04, 0.94, 0.04, steel)
    if (n % 4 === 0) body.box(n, 9.76, z + 0.18, 0.92, 0.38, 0.28, charcoal)
  }
  for (const y of [9.5, 10.03]) body.box(0, y, z, 16, 0.045, 0.045, steel)
}

function cameraCrane(body, x, z, height) {
  const yellow = 0xf6af25
  const p = (t) => [x - (x < 0 ? -1 : 1) * 21 * t, 3.3 + height * t, z + 18 * t]
  body.box(x, 1.64, z, 4.8, 3.3, 8.1, charcoal)
  body.box(x, 3.34, z, 5, 2.16, 4, yellow)
  body.box(x, 4.5, z, 4, 2.76, 3, 0x3f5568)
  for (let i = 0; i < 3; i++) body.beam(p(i / 3), p((i + 1) / 3), 1.5 - i * 0.35, yellow)
  body.beam([x, 4, z - 4], p(0.37), 0.52, steel)
  const [cx, cy, cz] = p(1)
  body.box(cx, cy, cz, 3, 0.54, 2.64, steel)
  body.box(cx, cy + 0.8, cz, 1, 0.88, 0.96, charcoal)
  body.beam([cx, cy + 1, cz], [cx - Math.sign(x), cy + 0.88, cz], 0.56, charcoal)
}

// Apartment blocks behind the stand: different setbacks and alternating
// loggias make each balcony read in silhouette from the starting grid.
function apartments(body, glazing, random) {
  const colors = [0xe1b48f, 0xf2e5c9, 0xd5c8ae, 0xefba81, 0xedd8bc]
  const creme = 0xf1e8dc
  const heights = [12, 8, 9, 16, 13, 7, 10]
  heights.forEach((floors, i) => {
    const x = -35 - random() * 3,
      z = -88 + 23 * i,
      width = 19.5 + random() * 2
    const y = floors * 3.15
    body.box(x - 7, y / 2, z, 14, y, width, colors[i % colors.length])
    body.box(x - 8, y + 1.1, z, 8, 2.3, width * 0.76, creme)
    body.box(x - 10, y + 2.3, z, 3, 1, width * 0.2, steel)
    body.box(x - 6, y, z, 17, 0.46, width + 1.5, creme)
    body.box(x - 6, y + 0.32, z, 17, 0.22, width + 1.5, i % 2 ? creme : 0xa75f4b)
    for (let j = 2; j < floors; j++) {
      const h = j * 3.15
      const half = width / 2 - 1
      const glass = i % 2 === 0 ? 0xb2bdc3 : 0x8e999e
      glazing.quad(
        [x + 0.05, h, z + half],
        [x + 0.05, h, z - half],
        [x + 0.05, h + 2.76, z - half],
        [x + 0.05, h + 2.76, z + half],
        glass,
        [0, 0.506, 1, 0.994],
      )
      for (const side of [-1, 1]) {
        const face = z + side * (half + 1.02)
        glazing.quad(
          [x - 1, h, face],
          [x - 13, h, face],
          [x - 13, h + 2.76, face],
          [x - 1, h + 2.76, face],
          glass,
          [0, 0.506, 1, 0.994],
        )
      }
      body.box(x + 0.68, h, z, 4.1, 0.38, width - 0.4, creme)
      body.box(x + 2.69, h + 0.54, z, 0.17, 0.85, width - 0.4, i % 2 ? creme : 0xbcc4c0)
      body.box(x + 2.68, h + 1.02, z, 0.09, 0.09, width - 0.4, 0x6e7e82)
      if (i % 2 === 0) body.box(x - 6, h, z, 13, 0.39, width + 2, creme)
      if (random() < 0.56) {
        const u = z + (random() - 0.5) * 12
        const awning = [0x943a21, 0x305d4d, creme][i % 3]
        body.quad(
          [x + 0.31, h + 2.9, u - 2.5],
          [x + 0.31, h + 2.9, u + 2.5],
          [x + 2.8, h + 2.3, u + 2.5],
          [x + 2.8, h + 2.3, u - 2.5],
          awning,
        )
        body.box(x + 2.8, h + 2.12, u, 0.09, 0.36, 5, awning)
      }
      if (random() < 0.6)
        body.box(x + 2.2, h + 1, z + (random() - 0.5) * 13, 0.91, 0.7, 2 + random() * 4, 0x455531)
    }
    for (const mult of [-1, 0, 1])
      body.box(x + 0.25, y / 2, z + mult * (width / 2 - 1.16), 1.16, y, 0.71, colors[i % colors.length])
  })
}

export function addVenue(scene) {
  let seed = 74138
  const random = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296
  const body = new Batch(),
    signs = new Batch(),
    glazing = new Batch(),
    spectators = new Batch()
  const lamps = Array.from({ length: 5 }, () => new Batch())
  // Scale the grandstand and pit modules to fit the harbour return.
  for (const batch of [body, signs, spectators]) batch.fit(0.84, 2.8, 0.83)
  grandstand(body, signs, spectators, random)
  for (const batch of [body, signs, glazing]) batch.fit(0.423, 2.2, 0.76)
  pits(body, signs, glazing)
  for (const batch of [body, signs, glazing]) batch.fit(1, 0, 1)
  bridge(body, signs, lamps)
  apartments(body, glazing, random)
  cameraCrane(body, -31, -94, 33)

  const common = { vertexColors: true, side: THREE.DoubleSide }
  body.build(scene, new THREE.MeshLambertMaterial(common))
  signs.build(scene, new THREE.MeshLambertMaterial({ ...common, map: sponsorMap() }), false)
  glazing.build(
    scene,
    new THREE.MeshStandardMaterial({ ...common, map: facadeMap(random), roughness: 0.23, metalness: 0.32 }),
    false,
  )
  spectators.build(
    scene,
    new THREE.MeshLambertMaterial({ ...common, map: crowdMap(random), alphaTest: 0.45 }),
    false,
  )
  const lights = lamps.map((batch) =>
    batch.build(
      scene,
      new THREE.MeshBasicMaterial({ color: 0x360606, side: THREE.DoubleSide, toneMapped: false }),
      false,
    ),
  )
  return {
    setLights(count) {
      lights.forEach((mesh, i) => mesh.material.color.setHex(i < count ? 0xff2117 : 0x360606))
    },
  }
}
