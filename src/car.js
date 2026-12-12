import * as THREE from 'three'
import { gearInfo } from './sim.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// All race cars share the same chassis, wheel meshes and contact map. Numbers and
// the secondary team colours are painted into a single replaceable livery sheet.
const TAU = Math.PI * 2
const { sin, cos, abs } = Math
const dark = '#14161c',
  carbon = '#252830',
  silver = '#b3bcc2',
  black = '#06070a'
const schemes = {
  '#ed171b': ['#f91c24', '#ffffff', '#272932', '#ffd147'],
  '#92a6af': ['#97acb4', '#02e3cc', '#101719', '#ffffff'],
  '#ff8000': ['#ff8000', '#67c5fb', '#181b20', '#101317'],
  '#182962': ['#1c3069', '#ffce19', '#101833', '#fa2034'],
  '#006f62': ['#007565', '#cdff39', '#073733', '#f1fffb'],
  '#1154dc': ['#135ae5', '#43d5ff', '#051e52', '#ffffff'],
  '#129bda': ['#138fdd', '#ff96c6', '#112941', '#ffffff'],
  '#f4f6ff': ['#f4f6ff', '#1d55ef', '#0c2575', '#e22835'],
  '#a29f9a': ['#b1b0ae', '#fa2529', '#16181c', '#ffffff'],
  '#e4e4e4': ['#e4e4e4', '#e51a24', '#23262c', '#141419'],
  '#393b44': ['#393b44', '#ffffff', '#121318', '#d7b476'],
}

function texture(size, draw, color = true) {
  const el = document.createElement('canvas')
  el.width = el.height = size
  const c = el.getContext('2d')
  c.scale(size / 2048, size / 2048)
  draw(c)
  const t = new THREE.CanvasTexture(el)
  t.anisotropy = 8
  if (color) t.colorSpace = THREE.SRGBColorSpace
  return t
}

function livery(color, number, detail) {
  const [base, stripe, belly, pin] = schemes[color] || [color, '#fcfcfa', dark, '#fed549']
  const silverTeam = color === '#92a6af'
  const orange = color === '#ff8000'
  const navy = color === '#182962'
  const pink = color === '#129bda'
  const white = color === '#e4e4e4' || color === '#f4f6ff'
  const rgb = new THREE.Color(base)
  const ink = rgb.r * 0.2126 + rgb.g * 0.7152 + rgb.b * 0.0722 > 0.31 ? '#101826' : '#ffffff'
  return texture(detail ? 2048 : 512, (c) => {
    const rect = (x, y, w, h, fill) => {
      c.fillStyle = fill
      c.fillRect(x, y, w, h)
    }
    const shape = (fill, ...v) => {
      c.beginPath()
      for (let i = 0; i < v.length; i += 2) c.lineTo(v[i], v[i + 1])
      c.closePath()
      c.fillStyle = fill
      c.fill()
    }
    const label = (txt, x, y, w, h, fill, slant = 0.18) => {
      c.save()
      c.translate(x, y)
      c.font = '1000 100px Arial Black, Arial, sans-serif'
      c.scale(w / c.measureText(txt).width, h / 72)
      c.transform(1, 0, -slant, 1, 0, 0)
      c.fillStyle = fill
      c.fillText(txt, 0, 36)
      c.restore()
    }
    function panel(row, fill, paint) {
      c.save()
      c.translate(0, row * 256)
      rect(0, 0, 2048, 256, fill)
      c.beginPath()
      c.rect(0, 2, 2048, 252)
      c.clip()
      paint()
      c.restore()
    }
    panel(0, base, () => {
      rect(512, 0, 512, 256, stripe)
      rect(1024, 0, 512, 256, belly)
      rect(1536, 0, 512, 256, pin)
    })
    // Reflect the paint, but typeset the two sides independently so
    // the sponsor names are readable from either side of the grid.
    for (const row of [1, 6])
      panel(row, base, () => {
        c.save()
        if (row === 6) {
          c.translate(2048, 0)
          c.scale(-1, 1)
        }
        shape(belly, 0, 165, 500, 210, 1720, 205, 2048, 128, 2048, 256, 0, 256)
        shape(stripe, 0, 158, 540, 197, 1670, 200, 2048, 118, 2048, 131, 1725, 211, 540, 209, 0, 170)
        shape(belly, 0, 0, 390, 0, 0, 108)
        shape(stripe, 400, 0, 463, 0, 0, 132, 0, 113)
        if (silverTeam || orange || navy) {
          shape(belly, 0, 158, 553, 176, 1336, 181, 2048, 118, 2048, 256, 0, 256)
          shape(
            silverTeam ? stripe : pin,
            0,
            149,
            555,
            169,
            1336,
            174,
            2048,
            111,
            2048,
            117,
            1336,
            181,
            553,
            176,
            0,
            158,
          )
        }
        if (white || pink) {
          shape(stripe, 0, 0, 1024, 0, 0, 111)
          shape(stripe, 2048, 32, 1620, 168, 2048, 117)
        }
        if (navy) shape(pin, 0, 0, 831, 0, 344, 55, 0, 128)
        if (color === '#a29f9a') shape(stripe, 0, 0, 350, 0, 523, 256, 0, 256)
        if (color === '#393b44')
          for (let i = 0; i < 6; i++) {
            shape(stripe, 1650 + i * 55, 0, 1668 + i * 55, 0, 1440 + i * 55, 98, 1427 + i * 55, 98)
          }
        c.restore()
        for (let i = 0; i < 3; i++) {
          const x = 440 + i * 72
          shape(ink, x, 148, x + 64, 99, x + 124, 99, x + 58, 148)
        }
        label('VELOCE', 715, 124, 807, 53, ink, 0.27)
        label('M O T O R S P O R T', 1075, 166, 425, 12, ink)
      })
    panel(2, base, () => {
      shape(stripe, 0, 0, 120, 0, 1100, 230, 1770, 256, 1024, 256)
      shape(belly, 0, 24, 1040, 256, 0, 256)
      if (navy) shape(pin, 0, 0, 1229, 0, 633, 48, 0, 137)
      if (orange || white) shape(belly, 0, 0, 927, 0, 590, 178, 0, 222)
      if (pink) shape(stripe, 2048, 0, 1393, 0, 1669, 256, 2048, 256)
      label('R L   /   G P', 270, 184, 379, 31, 'white')
      label(String(number), 1030, 105, 405, 94, ink, 0.3)
    })
    panel(3, base, () => {
      for (const x of [0, 2048]) {
        const s = x === 0 ? 1 : -1
        shape(belly, x, 0, x + s * 637, 0, x + s * 513, 88, x + s * 680, 256, x, 256)
        shape(
          stripe,
          x + s * 658,
          0,
          x + s * 712,
          0,
          x + s * 593,
          88,
          x + s * 730,
          256,
          x + s * 698,
          256,
          x + s * 536,
          88,
        )
      }
      if (navy || pink) shape(stripe, 554, 144, 1494, 144, 1700, 256, 300, 256)
      if (silverTeam) shape(belly, 581, 165, 1467, 165, 1501, 256, 550, 256)
      label(String(number), 784, 113, 450, 52, ink, 0.25)
      label('R E D L I N E', 829, 151, 399, 8, navy ? '#17172b' : ink)
      for (let i = 0; i < 3; i++) {
        const x = 874 + i * 105
        shape(pink ? '#1e2d49' : pin, x, 197, x + 65, 179, x + 150, 179, x + 90, 197)
      }
    })
    panel(4, pink || color === '#f4f6ff' ? stripe : belly, () => {
      shape(base, 0, 0, 371, 0, 139, 256, 0, 256)
      shape(stripe, 379, 0, 438, 0, 216, 256, 151, 256)
      shape(base, 2048, 0, 1882, 0, 1645, 256, 2048, 256)
      shape(stripe, 1870, 0, 1810, 0, 1580, 256, 1636, 256)
      label('R E D L I N E', 406, 128, 1240, 123, pink ? belly : '#fcfcfc')
    })
    panel(5, navy ? pin : base, () => {
      shape(belly, 0, 0, 695, 0, 195, 256, 0, 256)
      shape(stripe, 741, 0, 805, 0, 268, 256, 226, 256)
      label('APEX', 788, 128, 854, 103, ink, 0.24)
    })
    panel(7, base, () => {
      rect(0, 0, 2048, 45, stripe)
      rect(0, 214, 2048, 42, belly)
      label('R L   /   G P', 330, 129, 1310, 81, ink)
    })
  })
}

// The outer sidewall and brake cover use a radial projection; the right half
// of the same sheet wraps around the slick's tread.
function tyreTexture() {
  return texture(1024, (c) => {
    c.fillStyle = '#121316'
    c.fillRect(0, 0, 2048, 2048)
    c.save()
    c.translate(512, 512)
    const circle = (r, color, w) => {
      c.strokeStyle = color
      c.lineWidth = w
      c.beginPath()
      c.arc(0, 0, r, 0, TAU)
      c.stroke()
    }
    circle(464, '#303037', 1)
    circle(343, '#282a2e', 5)
    circle(448, '#f03637', 9)
    circle(361, '#f03637', 6)
    circle(317, '#84878c', 10)
    circle(308, '#15171b', 7)
    circle(298, '#3a3c41', 7)
    circle(219, '#101216', 143)
    circle(141, '#3e4044', 4)
    circle(88, '#111117', 96)
    for (let i = 0; i < 28; i++) {
      c.rotate(TAU / 28)
      c.save()
      c.translate(0, -215)
      c.rotate(0.22)
      c.fillStyle = '#26292e'
      c.fillRect(-9, -50, 18, 100)
      c.fillStyle = '#060709'
      c.fillRect(-6, -48, 12, 99)
      c.restore()
    }
    for (const [word, angle, step, size, col] of [
      ['R A D I A L', 0, 0.092, 67, '#ff4045'],
      ['R- ZERO', Math.PI, 0.126, 66, '#fa393d'],
      ['305 / 720', Math.PI * 0.5, 0.051, 28, '#8c8e8e'],
      ['SOFT  01', Math.PI * 1.5, 0.054, 32, '#a7a9aa'],
    ]) {
      c.save()
      c.rotate(angle - ((word.length - 1) * step) / 2)
      c.font = 'italic 900 ' + size + 'px Arial, sans-serif'
      c.textAlign = 'center'
      c.fillStyle = col
      for (const ch of word) {
        c.fillText(ch, 0, -404 + size * 0.36)
        c.rotate(step)
      }
      c.restore()
    }
    circle(67, '#08090b', 31)
    circle(55, '#b7a587', 14)
    for (const [r, col] of [
      [52, '#705843'],
      [44, '#bea575'],
      [35, '#16151b'],
      [26, '#05070c'],
    ]) {
      c.fillStyle = col
      c.beginPath()
      for (let k = 0; k < 6; k++) c.lineTo(r * sin((TAU * k) / 6), r * cos((TAU * k) / 6))
      c.fill()
    }
    c.restore()
    let noise = 92344
    for (let i = 1024; i < 2048; i++) {
      noise = (noise * 16807) % 2147483647
      const value = Math.round(24 + (noise % 10) + 2 * sin(i * 0.05))
      c.fillStyle = 'rgb(' + value + ',' + value + ',' + (value + 3) + ')'
      c.fillRect(i, 0, 1, 2048)
    }
    c.fillStyle = 'rgba(0,0,0,.35)'
    for (const x of [1070, 1992, 1536]) c.fillRect(x, 0, 5, 2048)
  })
}

function contactTexture() {
  return texture(512, (c) => {
    function shadow(x, z, w, l, opacity) {
      c.save()
      c.translate(1024 + x * 700, 1024 + z * 320)
      c.scale(w * 700, l * 320)
      const grad = c.createRadialGradient(0, 0, 0.08, 0, 0, 1)
      grad.addColorStop(0, 'rgba(0,0,0,' + opacity + ')')
      grad.addColorStop(0.6, 'rgba(0,0,0,' + opacity * 0.6 + ')')
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = grad
      c.fillRect(-1, -1, 2, 2)
      c.restore()
    }
    shadow(0, 0.5, 1.29, 2.45, 0.84)
    shadow(0, -1.39, 0.57, 1.5, 0.7)
    shadow(0, -2.46, 1.27, 0.51, 0.8)
    shadow(0, 2, 0.87, 0.87, 0.7)
    for (const x of [-0.82, 0.82])
      for (const z of [-1.78, 1.82]) {
        shadow(x, z, 0.52, 0.56, 0.72)
        shadow(x, z, 0.29, 0.26, 0.96)
      }
  })
}

// A ruled surface between columns of coordinates. Duplicated edge vertices
// let an aerofoil, its side and the neighbouring flaps catch light separately.
function surface(rows, cols, sample, tex) {
  const p = [],
    uv = [],
    ix = []
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) {
      const a = i / rows,
        b = j / cols,
        k = i * (cols + 1) + j
      p.push(...sample(a, b, i, j))
      uv.push(...(tex ? tex(a, b, i, j) : [a, b]))
      if (i < rows && j < cols) ix.push(k, k + cols + 1, k + 1, k + cols + 1, k + cols + 2, k + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(ix)
  g.computeVertexNormals()
  return g
}
const uvPanel = (row, u, v) => [0.003 + 0.994 * u, 1 - (row + 0.01 + 0.98 * v) / 8]
const V = (p) => new THREE.Vector3(...p)
const mat = (opts) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...opts })
const chassis = new Map()
let wheelMap, underMap

function build(detail) {
  const batches = {}
  const add = (name, g, tint = 0xffffff) => {
    if (typeof name === 'number') {
      // Columns 0..3 in the first row are the solid paint swatches.
      for (let j = 0; j < g.attributes.uv.count; j++) g.attributes.uv.setXY(j, (name + 0.5) / 4, 1 - 0.5 / 8)
      name = 'paint'
    }
    const tone = new THREE.Color(tint)
    const col = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < col.length; i += 3) tone.toArray(col, i)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    ;(batches[name] ??= []).push(g)
  }
  function box(name, pos, dim, tint, rot = 0) {
    add(name, new THREE.BoxGeometry(...dim).rotateX(rot).translate(...pos), tint)
  }
  function ball(name, pos, dim, tint) {
    add(
      name,
      new THREE.SphereGeometry(1, detail ? 20 : 10, detail ? 12 : 6).scale(...dim).translate(...pos),
      tint,
    )
  }
  function arm(name, p1, p2, r, tint, r2 = r, n = detail ? 9 : 5) {
    const a = V(p1),
      b = V(p2),
      length = b.distanceTo(a)
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      b.clone().sub(a).normalize(),
    )
    add(
      name,
      new THREE.CylinderGeometry(r2, r, length, n).applyQuaternion(q).translate(...a.lerp(b, 0.5)),
      tint,
    )
  }
  function pipe(name, points, r, tint) {
    const curve = new THREE.CatmullRomCurve3(points.map(V))
    add(name, new THREE.TubeGeometry(curve, detail ? 24 : 10, r, detail ? 10 : 5), tint)
  }
  // Sections [distance, half width, bottom, top, sideways centre, bottom taper].
  // The exponent gives the radiused-square sections used on the monocoque.
  const signed = (p, n) => Math.sign(p) * Math.pow(abs(p), n)
  function body(name, sections, power = 0.75, row = 0, side = 0, tint = 0xffffff) {
    const start = sections[0][0],
      end = sections.at(-1)[0]
    const at = (i, b) => {
      const [z, w, lo, hi, x = 0, taper = 0] = sections[i],
        angle = b * TAU
      const k = signed(cos(angle), power)
      return [
        x + w * signed(sin(angle), power) * (1 + Math.min(0, k) * taper),
        lo + (k + 1) * 0.5 * (hi - lo),
        z,
      ]
    }
    const segments = detail ? 28 : 12
    const n = sections.length - 1
    // Seam underneath. Nose graphics face a camera in front of the car.
    const g = surface(
      n,
      segments,
      (_, b, i) => at(i, b - 0.5),
      (_, b, i) => {
        let v = (sections[i][0] - start) / (end - start)
        if (row === 3) return uvPanel(3, 1 - b, 1 - v)
        if (side) return uvPanel(row, side === 1 ? 1 - v : v, abs(2 * b - 1))
        return uvPanel(row, b < 0.5 ? v : 1 - v, abs(2 * b - 1))
      },
    )
    add(row ? 'paint' : name, g, tint)
    // A little baked occlusion in the undercuts and where the two
    // outboard pods join the tub keeps the shaded surfaces readable.
    const col = g.attributes.color
    for (let k = 0; k < col.count; k++) {
      const b = (k % (segments + 1)) / segments
      let shade = 0.49 + 0.51 * Math.min(1, 1.34 + cos((b - 0.5) * TAU))
      if (side) shade *= 0.58 + 0.42 * Math.min(1, 1 + side * sin((b - 0.5) * TAU))
      col.setXYZ(k, col.getX(k) * shade, col.getY(k) * shade, col.getZ(k) * shade)
    }
  }
  // Diffuser, sculpted floor, skid plank and outer edge elements.
  body(
    'carbon',
    [
      [-1.56, 0.06, 0.066, 0.106],
      [-1.23, 0.36, 0.055, 0.118],
      [-0.89, 0.789, 0.05, 0.13],
      [-0.72, 0.854, 0.05, 0.13],
      [-0.53, 0.89, 0.05, 0.138],
      [1.39, 0.9, 0.048, 0.126],
      [1.53, 0.57, 0.05, 0.137],
      [1.94, 0.57, 0.072, 0.165],
      [2.07, 0.6, 0.113, 0.201],
      [2.24, 0.63, 0.231, 0.274],
      [2.26, 0.624, 0.246, 0.27],
      [2.262, 0.01, 0.248, 0.249],
    ],
    0.26,
    0,
    0,
    dark,
  )
  for (const s of [-1, 1]) {
    arm(2, [s * 0.82, 0.12, -0.69], [s * 0.886, 0.115, 1.38], 0.023)
    arm(1, [s * 0.824, 0.133, -0.57], [s * 0.889, 0.129, 1.37], 0.008)
    box('carbon', [s * 0.86, 0.159, 1.19], [0.015, 0.066, 0.43], carbon)
    for (let j = 0; j < (detail ? 4 : 2); j++) {
      const x = s * (0.12 + j * 0.156)
      box('carbon', [x, 0.135, 2.097], [0.014, 0.139, 0.37], dark, -0.34)
    }
    if (detail)
      for (let j = 0; j < 3; j++) {
        const x = s * (0.48 + j * 0.133)
        add(
          'carbon',
          surface(4, 1, (u, v) => {
            const h = 0.13 + 0.114 * sin(u * Math.PI)
            return [x + s * u * 0.083, 0.077 + (h - 0.077) * v, -0.882 + j * 0.028 + u * 0.46]
          }),
          dark,
        )
      }
  }
  // Main nose and rising chassis over the driver's legs.
  body(
    0,
    [
      [-2.71, 0.012, 0.184, 0.19],
      [-2.692, 0.063, 0.146, 0.218],
      [-2.642, 0.09, 0.141, 0.246],
      [-2.47, 0.102, 0.165, 0.293],
      [-2.25, 0.116, 0.195, 0.349],
      [-2.005, 0.135, 0.228, 0.43],
      [-1.74, 0.158, 0.26, 0.505],
      [-1.43, 0.19, 0.258, 0.552],
      [-1.17, 0.232, 0.172, 0.593],
      [-0.82, 0.292, 0.122, 0.639],
      [-0.57, 0.33, 0.106, 0.662],
      [-0.43, 0.345, 0.112, 0.656],
      [-0.365, 0.333, 0.12, 0.62],
      [-0.315, 0.308, 0.138, 0.53],
      [-0.312, 0.011, 0.142, 0.202],
    ],
    0.66,
    3,
  )
  body(
    2,
    [
      [-2.6, 0.067, 0.125, 0.154],
      [-2.3, 0.084, 0.155, 0.234],
      [-1.88, 0.118, 0.21, 0.293],
      [-1.51, 0.151, 0.19, 0.356],
      [-1.18, 0.184, 0.08, 0.274],
      [-0.49, 0.236, 0.072, 0.24],
    ],
    0.52,
  )
  // Cockpit bath, headrest and aerodynamic spine.
  body(
    'carbon',
    [
      [-0.465, 0.269, 0.209, 0.572],
      [-0.277, 0.316, 0.136, 0.53],
      [0.11, 0.322, 0.128, 0.551],
      [0.314, 0.323, 0.132, 0.721],
      [0.51, 0.325, 0.135, 0.696],
      [1.34, 0.21, 0.135, 0.448],
    ],
    0.6,
    0,
    0,
    black,
  )
  body(
    0,
    [
      [0.215, 0.078, 0.455, 0.756],
      [0.259, 0.235, 0.395, 0.774],
      [0.329, 0.298, 0.248, 0.796],
      [0.433, 0.319, 0.164, 0.829],
      [0.64, 0.325, 0.131, 0.819],
      [0.82, 0.296, 0.125, 0.76],
      [1.1, 0.258, 0.133, 0.686],
      [1.44, 0.202, 0.155, 0.586],
      [1.66, 0.177, 0.164, 0.548],
      [1.88, 0.144, 0.19, 0.49],
      [2.04, 0.107, 0.228, 0.438],
      [2.106, 0.071, 0.279, 0.399],
      [2.112, 0.005, 0.341, 0.347],
    ],
    0.84,
    2,
  )
  body(
    0,
    [
      [0.27, 0.04, 0.741, 1.016],
      [0.311, 0.139, 0.73, 1.051],
      [0.432, 0.148, 0.702, 1.05],
      [0.652, 0.148, 0.632, 1.01],
      [0.94, 0.125, 0.552, 0.924],
      [1.27, 0.084, 0.49, 0.789],
      [1.56, 0.045, 0.469, 0.654],
      [1.77, 0.013, 0.443, 0.53],
      [1.81, 0.006, 0.427, 0.47],
    ],
    0.8,
  )
  // Airbox mouth, dorsal fin and camera.
  ball('carbon', [0, 0.941, 0.29], [0.124, 0.105, 0.042], black)
  arm(1, [0, 0.843, 0.247], [0, 1.023, 0.255], 0.009)
  arm('carbon', [0, 1.017, 0.44], [0, 1.092, 0.44], 0.032, dark)
  arm(3, [-0.134, 1.083, 0.44], [0.134, 1.083, 0.44], 0.029)
  ball('carbon', [0, 1.084, 0.416], [0.039, 0.023, 0.025], black)
  for (const s of [-1, 1]) {
    const fin = [
      [0.41, 1.019, 0.74],
      [0.79, 0.996, 0.702],
      [1.19, 0.882, 0.56],
      [1.73, 0.755, 0.45],
      [1.74, 0.754, 0.458],
    ]
    add(
      'paint',
      surface(
        fin.length - 1,
        1,
        (_, v, i) => {
          const [z, hi, lo] = fin[i]
          return [s * 0.012, hi + v * (lo - hi), z]
        },
        (u, v) => uvPanel(7, s === 1 ? 1 - u : u, v),
      ),
    )
    // Crescent around the driver's shoulders.
    body(
      0,
      [
        [-0.556, 0.036, 0.375, 0.656, 0.266 * s],
        [-0.388, 0.066, 0.352, 0.647, 0.281 * s],
        [-0.19, 0.068, 0.35, 0.647, 0.285 * s],
        [0.09, 0.071, 0.347, 0.68, 0.284 * s],
        [0.242, 0.08, 0.357, 0.75, 0.251 * s],
        [0.372, 0.08, 0.329, 0.754, 0.227 * s],
        [0.57, 0.044, 0.352, 0.629, 0.235 * s],
      ],
      0.59,
    )
    arm('carbon', [s * 0.232, 0.632, -0.32], [s * 0.212, 0.666, 0.14], 0.027, dark)
    ball('carbon', [s * 0.174, 0.708, 0.152], [0.074, 0.077, 0.147], dark)
    // Upper and lower sidepod lips, recessed radiator opening and undercut.
    body(
      2,
      [
        [-0.758, 0.031, 0.426, 0.452, 0.37 * s],
        [-0.67, 0.184, 0.419, 0.472, 0.476 * s],
        [-0.555, 0.266, 0.4, 0.48, 0.532 * s],
        [-0.35, 0.281, 0.273, 0.475, 0.526 * s],
        [0.42, 0.161, 0.134, 0.333, 0.416 * s],
      ],
      0.58,
    )
    body(
      'carbon',
      [
        [-0.566, 0.177, 0.456, 0.545, 0.493 * s],
        [-0.559, 0.259, 0.43, 0.596, 0.529 * s],
        [-0.49, 0.275, 0.407, 0.626, 0.548 * s],
        [-0.385, 0.288, 0.375, 0.622, 0.553 * s],
      ],
      0.52,
      0,
      0,
      black,
    )
    ball('carbon', [s * 0.531, 0.515, -0.557], [0.259, 0.081, 0.032], black)
    body(
      0,
      [
        [-0.603, 0.175, 0.598, 0.61, 0.487 * s],
        [-0.568, 0.245, 0.582, 0.642, 0.532 * s],
        [-0.484, 0.31, 0.548, 0.658, 0.558 * s],
        [-0.409, 0.34, 0.358, 0.661, 0.556 * s, 0.23],
        [-0.321, 0.355, 0.243, 0.664, 0.548 * s, 0.31],
        [-0.158, 0.366, 0.183, 0.66, 0.538 * s, 0.38],
        [0.073, 0.372, 0.143, 0.637, 0.518 * s, 0.4],
        [0.312, 0.369, 0.112, 0.603, 0.491 * s, 0.38],
        [0.562, 0.357, 0.093, 0.534, 0.449 * s, 0.33],
        [0.83, 0.311, 0.093, 0.448, 0.407 * s, 0.26],
        [1.055, 0.272, 0.104, 0.371, 0.352 * s, 0.22],
        [1.25, 0.223, 0.126, 0.312, 0.306 * s, 0.17],
        [1.447, 0.156, 0.143, 0.279, 0.256 * s],
        [1.623, 0.076, 0.164, 0.228, 0.191 * s],
        [1.68, 0.014, 0.176, 0.201, 0.175 * s],
      ],
      0.66,
      s === 1 ? 6 : 1,
      s,
    )
    // Radiator louvres follow the sloping inboard edge of the pod.
    if (detail)
      for (let k = 0; k < 7; k++) {
        const z = 0.058 + 0.046 * k
        const y = 0.647 - 0.139 * z
        arm('carbon', [s * 0.39, y - 0.011, z], [s * 0.574, y - 0.01, z + 0.056], 0.008, black)
      }
    // Shadowed lower channels where the sidepod meets the floor.
    body(
      'carbon',
      [
        [-0.599, 0.126, 0.115, 0.247, 0.235 * s],
        [-0.314, 0.241, 0.093, 0.361, 0.266 * s],
        [0.132, 0.314, 0.081, 0.32, 0.316 * s],
        [0.695, 0.289, 0.087, 0.28, 0.294 * s],
        [1.156, 0.236, 0.086, 0.248, 0.273 * s],
        [1.515, 0.129, 0.083, 0.189, 0.207 * s],
      ],
      0.65,
      0,
      0,
      black,
    )
    // Mirrors, booms and small outboard fences.
    arm('carbon', [s * 0.304, 0.605, -0.457], [s * 0.561, 0.69, -0.412], 0.014, dark)
    arm('carbon', [s * 0.677, 0.601, -0.469], [s * 0.607, 0.688, -0.419], 0.012, dark)
    ball(0, [s * 0.595, 0.696, -0.407], [0.131, 0.043, 0.054])
    ball('metal', [s * 0.595, 0.698, -0.382], [0.11, 0.032, 0.038], silver)
    arm(1, [s * 0.503, 0.738, -0.412], [s * 0.697, 0.738, -0.407], 0.006)
    arm('carbon', [s * 0.53, 0.698, -0.424], [s * 0.53, 0.737, -0.416], 0.007, dark)
    arm('carbon', [s * 0.669, 0.698, -0.424], [s * 0.669, 0.737, -0.416], 0.007, dark)
    // Halo, shaped with a narrow swept central support.
    pipe(
      'carbon',
      [
        [s * 0.209, 0.719, 0.282],
        [s * 0.265, 0.818, 0.187],
        [s * 0.275, 0.893, 0.037],
        [s * 0.235, 0.913, -0.173],
        [s * 0.151, 0.923, -0.32],
        [0, 0.929, -0.404],
      ],
      0.027,
      carbon,
    )
    pipe(
      0,
      [
        [s * 0.236, 0.756, 0.263],
        [s * 0.287, 0.831, 0.2],
        [s * 0.297, 0.895, 0.043],
        [s * 0.257, 0.922, -0.177],
        [s * 0.164, 0.94, -0.331],
        [0, 0.944, -0.417],
      ],
      0.009,
    )
    if (detail) {
      arm(1, [s * 0.158, 0.931, -0.342], [s * 0.064, 0.944, -0.406], 0.011)
      arm('carbon', [s * 0.245, 0.642, -0.283], [s * 0.235, 0.663, -0.346], 0.017, dark)
    }
  }
  arm('driver', [0, 0.629, -0.524], [0, 0.922, -0.406], 0.016, carbon, 0.024)
  // Closed helmet shell with a curved, flush gold visor and a dark rim.
  // Hiding this batch gives the eye camera its binocular sightline.
  ball('carbon', [0, 0.608, 0.076], [0.239, 0.128, 0.174], carbon)
  body(
    'driver',
    [
      [-0.086, 0.022, 0.727, 0.802],
      [-0.073, 0.076, 0.701, 0.827],
      [-0.041, 0.099, 0.694, 0.873],
      [0.002, 0.119, 0.69, 0.918],
      [0.077, 0.137, 0.683, 0.951],
      [0.136, 0.129, 0.68, 0.942],
      [0.204, 0.088, 0.705, 0.898],
      [0.238, 0.033, 0.758, 0.849],
      [0.24, 0.005, 0.791, 0.8],
    ],
    0.78,
    0,
    0,
    '#f3eee5',
  )
  for (const rim of [true, false]) {
    add(
      rim ? 'driver' : 'visor',
      surface(20, 4, (u, v) => {
        const th = (u - 0.5) * (rim ? 3.29 : 3.08),
          r = rim ? 1 : 1.018
        const h = (rim ? 0.089 : 0.067) * (1 - 0.32 * Math.pow(abs(2 * u - 1), 4))
        return [
          r * 0.138 * sin(th),
          0.814 + (0.5 - v) * h + 0.015 * (1 - cos(th)),
          0.067 - r * 0.165 * cos(th) + 0.004 * (2 * v - 1) ** 2,
        ]
      }),
      rim ? '#0c111a' : '#c89233',
    )
  }
  pipe(
    'driver',
    [
      [-0.127, 0.882, 0.134],
      [-0.111, 0.877, -0.009],
      [0, 0.875, -0.074],
      [0.111, 0.877, -0.009],
      [0.127, 0.882, 0.134],
    ],
    0.011,
    '#151b2e',
  )
  pipe(
    'driver',
    [
      [-0.129, 0.766, 0.162],
      [-0.113, 0.761, -0.011],
      [0, 0.756, -0.084],
      [0.113, 0.761, -0.011],
      [0.129, 0.766, 0.162],
    ],
    0.011,
    '#e53011',
  )
  for (const s of [-1, 1]) {
    arm('driver', [s * 0.127, 0.826, 0.074], [s * 0.144, 0.826, 0.074], 0.015, silver)
    if (detail) {
      ball('steering', [s * 0.145, 0.633, -0.262], [0.042, 0.065, 0.064], '#232732')
      ball('steering', [s * 0.128, 0.645, -0.225], [0.036, 0.029, 0.031], '#151825')
      arm('steering', [s * 0.14, 0.59, -0.233], [s * 0.147, 0.615, -0.216], 0.009, '#ededee')
      for (let k = 0; k < 3; k++) {
        const x = s * (0.077 + k * 0.016)
        ball('steering', [x, 0.661, -0.247], [0.007, 0.007, 0.007], ['#de1420', '#1864df', '#cddb30'][k])
      }
    }
  }
  if (detail) {
    box('steering', [0, 0.617, -0.279], [0.299, 0.154, 0.052], dark, -0.245)
    box('steering', [0, 0.639, -0.254], [0.145, 0.096, 0.012], black, -0.245)
    for (const s of [-1, 1]) {
      arm('steering', [s * 0.104, 0.605, -0.268], [s * 0.104, 0.611, -0.24], 0.014, '#50545b')
      arm('steering', [s * 0.104, 0.611, -0.239], [s * 0.104, 0.613, -0.231], 0.012, '#16191f')
      arm('steering', [s * 0.107, 0.614, -0.23], [s * 0.113, 0.621, -0.23], 0.002, '#efe5d7')
      pipe(
        'steering',
        [
          [s * 0.112, 0.688, -0.257],
          [s * 0.145, 0.688, -0.26],
          [s * 0.144, 0.551, -0.227],
          [s * 0.115, 0.553, -0.228],
        ],
        0.015,
        black,
      )
    }
  }
  // Twin wishbones and push rods connect to inboard brake ducts.
  for (const s of [-1, 1])
    for (const front of [true, false]) {
      const z = front ? -1.78 : 1.82
      const x = s * (front ? 0.652 : 0.605)
      for (const top of [false, true]) {
        const y = top ? 0.435 : 0.238
        for (const aft of [-1, 1]) {
          arm(
            'carbon',
            [x, y, z],
            [
              s * 0.064,
              y + (top ? (front && aft < 0 ? -0.086 : 0.014) : front && aft > 0 ? 0.036 : -0.032),
              z + aft * (aft === 1 ? 0.416 : 0.239),
            ],
            top ? 0.017 : 0.021,
            carbon,
            0.029,
          )
        }
      }
      arm('carbon', [x, 0.201, z], [s * 0.056, front ? 0.474 : 0.434, z + 0.321], 0.018, dark, 0.023)
      arm('carbon', [x, 0.388, z - 0.124], [s * 0.067, 0.327, z - 0.237], 0.014, carbon)
      if (!front) arm('metal', [s * 0.081, 0.346, z], [x, 0.346, z], 0.039, dark)
      arm('carbon', [x, 0.36, z], [s * 0.82, 0.36, z], 0.173, dark, 0.201)
      if (detail) {
        ball('carbon', [x, 0.392, z - 0.118], [0.081, 0.116, 0.122], carbon)
        ball('carbon', [x, 0.393, z - 0.192], [0.071, 0.083, 0.061], black)
        arm('metal', [x, 0.441, z], [s * 0.688, 0.441, z], 0.028, silver)
      }
    }
  // Swept four-piece front wing. Each element has an elliptic leading edge
  // and a tapered trailing edge instead of a slab profile.
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const foil = (u, v) => {
        const a = TAU * v,
          t = 0.5 - 0.5 * cos(a)
        const x = k === 0 ? u * 0.993 : 0.075 + u * 0.918
        const rise = 0.066 + (0.04 + 0.017 * k) * sin(Math.PI * (0.118 + 0.833 * u)) ** 2
        const y = rise + 0.039 * k + (0.025 + 0.009 * k) * t + 0.012 * sin(a) * (1.5 - t)
        const z = -2.806 + 0.158 * u ** 1.6 + (k === 0 ? 0.186 * t : 0.175 + 0.092 * (k - 1) + 0.107 * t)
        return [s * x, y, z]
      }
      add(
        k === 0 ? 'carbon' : k === 1 ? 2 : k === 2 ? 1 : 0,
        surface(detail ? 20 : 9, detail ? 10 : 5, foil),
        k === 0 ? dark : 0xffffff,
      )
      if (k === 3)
        pipe(
          1,
          [0.01, 0.21, 0.39, 0.56, 0.74, 0.95].map((u) => foil(u, 0.46)),
          0.005,
        )
    }
    const end = [
      [-2.665, 0.068, 0.095],
      [-2.626, 0.06, 0.162],
      [-2.493, 0.058, 0.221],
      [-2.291, 0.067, 0.253],
      [-2.195, 0.092, 0.25],
      [-2.182, 0.189, 0.247],
    ]
    const plate = surface(
      end.length - 1,
      1,
      (_, v, i) => {
        const [z, lo, hi] = end[i]
        return [s * (0.996 - v * 0.006), hi + (lo - hi) * v, z]
      },
      (_, v, i) => uvPanel(5, s > 0 ? 1 - i / (end.length - 1) : i / (end.length - 1), v),
    )
    add('paint', plate)
    add(2, plate.clone().translate(-s * 0.008, 0, 0))
    arm('carbon', [s * 0.988, 0.061, -2.63], [s * 0.989, 0.066, -2.178], 0.012, carbon)
    if (detail)
      for (const x of [0.218, 0.548, 0.816]) {
        arm('carbon', [s * x, 0.108, -2.642 + 0.148 * x], [s * x, 0.217, -2.374 + 0.119 * x], 0.007, carbon)
      }
    arm('carbon', [s * 0.067, 0.186, -2.47], [s * 0.081, 0.097, -2.645], 0.025, dark)
  }

  // Rear wing, DRS flap and the low beam running across the diffuser.
  for (const s of [-1, 1]) {
    arm('carbon', [s * 0.107, 0.261, 2.01], [s * 0.109, 0.656, 2.195], 0.032, carbon, 0.023)
    arm('carbon', [s * 0.109, 0.656, 2.195], [s * 0.11, 0.67, 2.308], 0.023, carbon)
    arm('carbon', [s * 0.456, 0.164, 2.034], [s * 0.587, 0.645, 2.257], 0.024, dark)
    arm('carbon', [s * 0.588, 0.638, 2.531], [s * 0.45, 0.158, 2.158], 0.022, dark)
    const end = [
      [2.093, 0.469, 0.624],
      [2.144, 0.392, 0.759],
      [2.253, 0.362, 0.838],
      [2.431, 0.486, 0.901],
      [2.584, 0.606, 0.914],
      [2.599, 0.65, 0.902],
    ]
    const plate = surface(
      end.length - 1,
      2,
      (_, v, i) => {
        const [z, lo, hi] = end[i]
        return [s * (0.597 - v * 0.029), hi + (lo - hi) * v, z]
      },
      (_, v, i) => uvPanel(5, s > 0 ? 1 - i / (end.length - 1) : i / (end.length - 1), v),
    )
    add('paint', plate)
    add(2, plate.clone().translate(-s * 0.008, 0, 0))
    arm('carbon', [s * 0.58, 0.499, 2.109], [s * 0.573, 0.374, 2.258], 0.016, dark)
    arm(1, [s * 0.596, 0.89, 2.592], [s * 0.575, 0.677, 2.593], 0.008)
  }
  for (const k of [0, 1]) {
    add(
      'carbon',
      surface(detail ? 22 : 9, detail ? 12 : 6, (u, v) => {
        const x = 2 * u - 1,
          a = TAU * v,
          t = 0.5 - 0.5 * cos(a)
        return [
          x * 0.582,
          0.618 + k * 0.116 + 0.094 * t + 0.028 * sin(a) * (1.5 - t) + 0.038 * x ** 4,
          2.126 + k * 0.228 + (0.307 - 0.137 * k) * t,
        ]
      }),
      dark,
    )
  }
  add(
    'paint',
    surface(
      12,
      2,
      (u, v) => {
        const x = 2 * u - 1
        return [x * 0.584, 0.931 - 0.201 * v + 0.014 * x ** 4, 2.62 - 0.096 * v]
      },
      (u, v) => uvPanel(4, u, v),
    ),
  )
  add(
    2,
    surface(12, 1, (u, v) => {
      const x = 2 * u - 1
      return [x * 0.584, 0.932 - 0.204 * v + 0.014 * x ** 4, 2.607 - 0.096 * v]
    }),
  )
  arm(1, [-0.588, 0.933, 2.62], [0.588, 0.933, 2.62], 0.008)
  arm('carbon', [0, 0.642, 2.218], [0, 0.923, 2.455], 0.024, carbon)
  arm('carbon', [0, 0.923, 2.455], [0, 0.923, 2.612], 0.024, carbon, 0.011)
  box('carbon', [0, 0.313, 2.253], [1.015, 0.027, 0.333], dark, -0.323)
  arm('metal', [0, 0.412, 1.962], [0, 0.455, 2.347], 0.097, '#645049', 0.079, 22)
  arm('light', [0, 0.455, 2.346], [0, 0.458, 2.361], 0.071, 0x000000, 0.071, 22)
  box('carbon', [0, 0.312, 2.084], [0.299, 0.207, 0.307], dark)
  arm('metal', [0, 0.454, 2.339], [0, 0.455, 2.347], 0.081, '#8a7568', 0.082, 28)
  box('carbon', [0, 0.201, 2.3], [0.121, 0.217, 0.118], dark)
  box('light', [0, 0.217, 2.363], [0.074, 0.143, 0.016])
  if (detail)
    for (let j = 0; j < 5; j++) {
      box('carbon', [0, 0.152 + j * 0.028, 2.375], [0.079, 0.006, 0.006], black)
    }
  const result = {}
  for (const [name, list] of Object.entries(batches)) {
    let key = name
    if (!detail && ['driver', 'visor', 'metal'].includes(name)) key = 'carbon'
    ;(result[key] ??= []).push(...list)
  }
  for (const name of Object.keys(result)) result[name] = mergeGeometries(result[name])
  return result
}

function wheelGeometry(detail) {
  // The rear pair is wider. A single instance matrix scales only the axle.
  const shape = [
    [-0.164, 0],
    [-0.165, 0.233],
    [-0.156, 0.312],
    [-0.151, 0.337],
    [-0.137, 0.351],
    [-0.12, 0.357],
    [-0.086, 0.36],
    [0.084, 0.36],
    [0.124, 0.357],
    [0.143, 0.348],
    [0.153, 0.33],
    [0.157, 0.296],
    [0.154, 0.246],
    [0.151, 0.229],
    [0.149, 0.219],
    [0.144, 0.212],
    [0.146, 0.102],
    [0.13, 0.072],
    [0.142, 0.056],
    [0.165, 0.051],
    [0.169, 0.039],
    [0.17, 0],
  ]
  const rings = detail ? shape : shape.filter((_, i) => [0, 2, 4, 6, 7, 9, 11, 13, 16, 18, 21].includes(i))
  return surface(
    rings.length - 1,
    detail ? 64 : 24,
    (_, b, i) => {
      const [x, r] = rings[i]
      return [x, r * sin(b * TAU), r * cos(b * TAU)]
    },
    (_, b, i) => {
      const [x, r] = rings[i]
      if (i <= (detail ? 10 : 5)) return [0.75 + x * 1.5, b]
      return [0.25 - r * 0.686 * cos(TAU * b), 0.75 + r * 0.686 * sin(TAU * b)]
    },
  )
}

export function createCar(color, number, detail = true) {
  if (!chassis.has(detail)) chassis.set(detail, { ...build(detail), wheels: wheelGeometry(detail) })
  const geo = chassis.get(detail)
  const car = new THREE.Group()
  car.name = 'Formula ' + number
  wheelMap ??= tyreTexture()
  underMap ??= contactTexture()
  const mats = {
    paint: mat({ map: livery(color, number, detail), metalness: 0.31, roughness: 0.235, vertexColors: true }),
    carbon: mat({ vertexColors: true, metalness: 0.22, roughness: 0.44 }),
    wheels: mat({ map: wheelMap, roughness: 0.68 }),
    light: new THREE.MeshBasicMaterial({ color: 0x5d0805, vertexColors: true }),
  }
  if (detail) {
    mats.metal = mat({ vertexColors: true, metalness: 0.73, roughness: 0.245 })
    mats.driver = mat({ vertexColors: true, metalness: 0.1, roughness: 0.19 })
    mats.steering = mat({ vertexColors: true, metalness: 0.12, roughness: 0.59 })
    mats.visor = mat({ vertexColors: true, metalness: 0.64, roughness: 0.12 })
  }
  const meshes = {}
  for (const [key, g] of Object.entries(geo)) {
    const m = key === 'wheels' ? new THREE.InstancedMesh(g, mats[key], 4) : new THREE.Mesh(g, mats[key])
    car.add(m)
    m.name = key
    m.castShadow = true
    m.receiveShadow = true
    meshes[key] = m
  }
  const wheelRig = new THREE.Group()
  let dash,
    dashMap,
    dashboardTime = 0,
    arms
  const shoulder = new THREE.Vector3(),
    wrist = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0)
  if (detail) {
    arms = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.044, 0.051, 1, 12), mats.steering, 2)
    arms.geometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(Array(arms.geometry.attributes.position.count * 3).fill(0.016), 3),
    )
    arms.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    arms.name = 'sleeves'
    car.add(arms)
    wheelRig.position.set(0, 0.609, -0.276)
    car.add(wheelRig)
    wheelRig.add(meshes.steering)
    meshes.steering.position.set(0, -0.622, 0.27)
    const screen = document.createElement('canvas')
    screen.width = 256
    screen.height = 128
    dashMap = new THREE.CanvasTexture(screen)
    dashMap.colorSpace = THREE.SRGBColorSpace
    dashMap.generateMipmaps = false
    dashMap.minFilter = THREE.LinearFilter
    dashMap.anisotropy = 4
    dash = new THREE.Mesh(
      new THREE.PlaneGeometry(0.131, 0.078),
      new THREE.MeshBasicMaterial({ map: dashMap, toneMapped: false }),
    )
    dash.rotation.x = -0.245
    dash.position.set(0, 0.017, 0.024)
    dash.visible = false
    wheelRig.add(dash)
  }
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2048 / 700, 6.4),
    new THREE.MeshBasicMaterial({
      map: underMap,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.016
  shadow.name = 'contact'
  car.add(shadow)
  const wheels = meshes.wheels
  wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  const pivot = new THREE.Object3D()
  let theta = 0
  car.userData.update = (speed, steer, brake, dt) => {
    if (detail) {
      wheelRig.rotation.z = -0.74 * Math.atan(steer * 7.8)
      for (const s of [-1, 1]) {
        shoulder.set(s * 0.156, 0.534, -0.028)
        wrist
          .set(s * 0.145, 0.011, 0.008)
          .applyQuaternion(wheelRig.quaternion)
          .add(wheelRig.position)
        pivot.position.lerpVectors(shoulder, wrist, 0.5)
        pivot.scale.set(1, wrist.distanceTo(shoulder), 1)
        pivot.quaternion.setFromUnitVectors(up, wrist.sub(shoulder).normalize())
        pivot.updateMatrix()
        arms.setMatrixAt(s < 0 ? 0 : 1, pivot.matrix)
      }
      arms.instanceMatrix.needsUpdate = true
      pivot.scale.set(1, 1, 1)
    }
    if (dash?.visible && (dashboardTime -= dt) <= 0) {
      dashboardTime = 0.055
      const { gear, rpm } = gearInfo(speed)
      const c = dashMap.image.getContext('2d')
      c.fillStyle = '#060b0f'
      c.fillRect(0, 0, 256, 128)
      c.textAlign = 'center'
      c.font = 'bold 92px monospace'
      c.fillStyle = 'white'
      c.fillText(gear, 46, 108)
      c.font = 'bold 42px monospace'
      c.fillText(Math.round(speed * 3.6) + '', 169, 74)
      c.font = 'bold 22px monospace'
      c.fillStyle = '#81c8de'
      c.fillText('KM/H', 169, 100)
      for (let k = 0; k < 14; k++) {
        c.fillStyle = rpm < 6100 + k * 440 ? '#21282e' : k < 5 ? '#00ee84' : k < 9 ? '#ff251e' : '#3a78ff'
        c.fillRect(k * 18 + 3, 6, 14, 16)
      }
      dashMap.needsUpdate = true
    }
    theta = (theta - (speed * dt) / 0.36) % TAU
    let index = 0
    for (const side of [-1, 1])
      for (const front of [true, false]) {
        pivot.position.set(side * (front ? 0.833 : 0.804), 0.36, front ? -1.78 : 1.82)
        pivot.scale.x = front ? 1 : 1.185
        pivot.rotation.set(theta * side, (side === 1 ? 0 : Math.PI) - (front ? steer : 0), 0, 'YXZ')
        pivot.updateMatrix()
        wheels.setMatrixAt(index++, pivot.matrix)
      }
    wheels.instanceMatrix.needsUpdate = true
    mats.light.color.setRGB(0.146 + brake * 3, 0.003 + 0.068 * brake, 0.002 + 0.01 * brake)
  }
  car.userData.setLivery = (nextColor, nextNumber) => {
    const old = mats.paint.map
    mats.paint.map = livery(nextColor, nextNumber, detail)
    old.dispose()
    car.name = 'Formula ' + nextNumber
  }
  car.userData.setCockpit = (enabled) => {
    if (detail) {
      meshes.driver.visible = meshes.visor.visible = !enabled
      dash.visible = enabled
    }
  }
  car.userData.dispose = () => {
    arms?.geometry.dispose()
    arms?.dispose()
    dash?.geometry.dispose()
    dash?.material.dispose()
    dashMap?.dispose()
    mats.paint.map.dispose()
    for (const m of Object.values(mats)) m.dispose()
    shadow.material.dispose()
    shadow.geometry.dispose()
    wheels.dispose()
  }
  car.userData.update(0, 0, 0, 0)
  return car
}
