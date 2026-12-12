import * as THREE from 'three'
import { drivers } from './roster.js'

// Shared swatches and atlas layout. The helmet colours vary by race number
// independently of the team, so changing seats also changes the onboard car.
const schemes = {
  '#ed171b': ['#e8151d', '#faf4e9', '#191b20', '#ffcc33'],
  '#92a6af': ['#a6b8be', '#02e3cc', '#101719', '#ffffff'],
  '#ff8000': ['#ff8000', '#67c5fb', '#181b20', '#101317'],
  '#182962': ['#142751', '#ffce19', '#0d152f', '#fa2034'],
  '#006f62': ['#007565', '#cdff39', '#073733', '#f1fffb'],
  '#1154dc': ['#135ae5', '#43d5ff', '#051e52', '#ffffff'],
  '#129bda': ['#138fdd', '#ff96c6', '#112941', '#ffffff'],
  '#f4f6ff': ['#f4f6ff', '#1d55ef', '#0c2575', '#e22835'],
  '#a29f9a': ['#b1b0ae', '#fa2529', '#16181c', '#ffffff'],
  '#e4e4e4': ['#e4e4e4', '#e51a24', '#23262c', '#141419'],
  '#393b44': ['#393b44', '#ffffff', '#121318', '#d7b476'],
}

export function helmetColours(color, number) {
  const [base, stripe, belly, pin] = schemes[color] || [color, 'white', '#1d1d25', '#fece25']
  return [base, number % 2 ? stripe : pin, number % 3 ? belly : stripe]
}

export function tyreAccent(color) {
  const [base, stripe] = schemes[color] || [color, 'white']
  return ['#92a6af', '#182962', '#006f62', '#f4f6ff', '#a29f9a', '#e4e4e4', '#393b44'].includes(color)
    ? stripe
    : base
}

export function texture(size, draw, color = true) {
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

export function livery(color, number, detail) {
  const [base, stripe, belly, pin] = schemes[color] || [color, '#fcfcfa', '#181a21', '#fed549']
  const team = drivers.find((d) => d.color === color)?.team || 'Redline'
  const title = team.toUpperCase()
  const lettering = team === 'Ferrari' ? 'FERRARI' : team === 'Mercedes' ? 'MERCEDES-AMG' : title
  const works = team === 'Ferrari' ? 'SCUDERIA' : team === 'Mercedes' ? 'AMG' : 'RACING'
  const nation =
    team === 'Ferrari'
      ? ['#158448', '#f9f7ed', '#ca1824']
      : team === 'Mercedes'
        ? ['#171a1e', '#be1920', '#ffca22']
        : [base, stripe, belly]
  const scarlet = color === '#ed171b'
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
    const insignia = (x, y, r, fill) => {
      c.save()
      c.translate(x, y)
      c.scale(r, r)
      shape(
        fill,
        -0.88,
        0.45,
        -0.18,
        -0.45,
        0.62,
        -0.45,
        0.41,
        -0.17,
        -0.08,
        -0.17,
        -0.28,
        0.09,
        0.2,
        0.09,
        -0.08,
        0.45,
      )
      shape(fill, 0.05, 0.45, 0.47, -0.07, 0.82, -0.07, 0.43, 0.45)
      c.restore()
    }
    const seam = (x, y, w, h) => {
      rect(x, y, w, h, '#13151d99')
      rect(x + (w < h ? 2 : 0), y + (h < w ? 1 : 0), w, h, '#fffced47')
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
      // Top strip wraps around the driver's halo. The centre of this row
      // remains reserved for the four plain paint chips sampled by the body.
      rect(0, 0, 2048, 92, '#151923')
      rect(0, 3, 2048, 3, stripe)
      rect(0, 10, 2048, 3, silverTeam || navy || white ? stripe : base)
      rect(0, 76, 2048, 3, silverTeam || navy || white ? stripe : base)
      for (const x of [437, 601, 1446, 1610]) {
        rect(x, 16, 2, 58, '#07090f')
        rect(x + 2, 16, 1, 58, '#6e717b')
        for (const y of [22, 65]) {
          rect(x - 8, y, 4, 4, '#a9acb0')
          rect(x - 7, y + 1, 2, 2, '#252b30')
        }
      }
      for (const x of [95, 1632]) {
        insignia(x + 65, 45, 62, stripe)
        label('REDLINE', x + 129, 43, 179, 24, 'white')
      }
      const halo = scarlet ? 'SCUDERIA  FERRARI' : lettering
      label(halo, 751, 44, 546, 32, '#fbfbf7', 0.08)
      for (const x of [646, 1336]) {
        for (let i = 0; i < 3; i++) rect(x + i * 23, 33, 23, 22, nation[i])
      }
      for (const x of [480, 1526]) {
        label(String(number), x, 45, number < 10 ? 32 : 56, 37, '#d9e1ea', 0.17)
      }
      // Decals on the upper front flap, readable from the front of the car.
      rect(0, 162, 2048, 94, scarlet || navy || orange ? belly : base)
      if (silverTeam) rect(0, 162, 2048, 94, belly)
      const flapInk = white || color === '#a29f9a' ? '#17202a' : '#fcfcf9'
      label('R E D L I N E', 467, 209, 950, 53, flapInk, 0.14)
      insignia(280, 209, 138, stripe)
      for (let k = 0; k < 3; k++)
        shape(stripe, 1560 + k * 122, 250, 1650 + k * 122, 164, 1700 + k * 122, 164, 1610 + k * 122, 250)
      rect(0, 164, 2048, 4, stripe)
      rect(0, 248, 2048, 2, pin)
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
        if (scarlet || silverTeam || navy || orange) {
          const sweep = c.createLinearGradient(0, 0, 1800, 205)
          sweep.addColorStop(0, base)
          sweep.addColorStop(0.43, base)
          sweep.addColorStop(1, silverTeam ? '#273238' : scarlet ? '#a00816' : navy ? '#091429' : '#cd410b')
          rect(0, 0, 2048, 256, sweep)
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
        if (scarlet) {
          shape(stripe, 0, 0, 634, 0, 427, 21, 179, 78, 0, 143)
          shape(base, 0, 0, 555, 0, 354, 23, 130, 82, 0, 126)
          shape('#400611', 0, 202, 1520, 177, 2048, 138, 2048, 176, 1253, 206, 0, 248)
          shape(pin, 0, 189, 1270, 185, 2048, 135, 2048, 138, 1262, 188, 0, 193)
        }
        if (navy) {
          shape(pin, 0, 154, 389, 175, 918, 20, 1526, 0, 2048, 40, 1789, 0, 536, 0)
          shape(belly, 240, 43, 488, 152, 914, 30, 1588, 0, 1003, 0)
        }
        if (orange) {
          shape(belly, 0, 0, 1067, 0, 589, 29, 413, 42, 25, 133)
          for (let i = 0; i < 8; i++)
            shape('#161729', 2048 - 75 * i, 11, 2013 - 75 * i, 16, 1826 - 63 * i, 158, 1867 - 63 * i, 149)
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
        // Print a restrained constructor wordmark and small technical
        // markings. The sidepods use separate left and right UV islands.
        const reverse = row === 6
        const start = reverse ? 791 : 395
        if (silverTeam) {
          for (let k = 0; k < 175; k++) {
            const x = reverse ? 190 + 13 * (k % 25) : 1510 + 13 * (k % 25)
            const y = 35 + 22 * Math.floor(k / 25)
            const w = 4 + (5 * (k % 4)) / 3
            shape('#c6f7ef', x, y, x + w, y + 6, x, y + 12, x - w, y + 6)
          }
        }
        if (navy) {
          shape(belly, start - 75, 57, start + 1020, 68, start + 913, 160, start - 56, 165)
          shape(pin, start - 51, 165, start + 913, 160, start + 810, 170, start - 60, 171)
        }
        label(lettering, start, 113, 862, 40, ink, team === 'Ferrari' ? 0 : 0.13)
        label(works.split('').join(' '), start + 22, 79, 261, 11, ink, 0.08)
        label('M O T O R S P O R T', start + 320, 149, 365, 11, ink, 0.08)
        if (!silverTeam) {
          const zone = reverse ? 395 : 1489
          insignia(zone + 21, 85, 60, navy ? '#fcce18' : ink)
          label('ORBIT', zone - 57, 116, 162, 15, ink, 0.1)
        }
        label('V6', start + 724, 148, 44, 11, ink, 0.08)
        for (let i = 0; i < 4; i++) rect(start + 787 + i * 18, 144, 8, 9, ink)

        for (let k = 0; k < 3; k++) rect(start + k * 87, 146, 87, 7, nation[k])
        const badge = reverse ? 1765 : 190
        rect(badge - 2, 67, 133, 70, belly)
        label('R ' + number, badge + 10, 85, 101, 13, stripe)
        label('R E D L I N E', badge + 8, 107, 110, 8, 'white')
        rect(badge + 10, 122, 101, 3, pin)
        const seam = reverse ? 1710 : 333
        rect(seam, 0, 2, 185, '#1714178a')
        rect(seam + 2, 0, 2, 185, '#fffffc4d')
        for (let i = 0; i < 5; i++) rect(seam - 10, 19 + i * 34, 4, 4, '#131722')
      })
    panel(2, base, () => {
      if (silverTeam || scarlet || orange) {
        const g = c.createLinearGradient(0, 0, 2048, 0)
        g.addColorStop(0, base)
        g.addColorStop(0.45, base)
        g.addColorStop(1, silverTeam ? '#1b292f' : scarlet ? '#a41219' : '#22262c')
        rect(0, 0, 2048, 256, g)
      }
      shape(stripe, 0, 0, 120, 0, 1100, 230, 1770, 256, 1024, 256)
      shape(belly, 0, 24, 1040, 256, 0, 256)
      if (navy) shape(pin, 0, 0, 1229, 0, 633, 48, 0, 137)
      if (orange || white) shape(belly, 0, 0, 927, 0, 590, 178, 0, 222)
      if (pink) shape(stripe, 2048, 0, 1393, 0, 1669, 256, 2048, 256)
      if (scarlet) {
        shape(stripe, 0, 0, 2048, 0, 2048, 20, 980, 17, 501, 34, 132, 34)
        shape(pin, 0, 28, 1018, 239, 1356, 256, 1031, 240, 0, 24)
      }
      if (silverTeam)
        for (let j = 0; j < 5; j++) {
          for (let i = 0; i < 18; i++) {
            const x = 193 + i * 84 + j * 24,
              y = 8 + j * 11
            shape(
              '#f4ffffa6',
              x,
              y,
              x + 22,
              y + 5,
              x + 33,
              y - 3,
              x + 29,
              y + 7,
              x + 49,
              y + 11,
              x + 23,
              y + 9,
              x + 8,
              y + 12,
              x + 13,
              y + 6,
            )
          }
        }
      label('REDLINE', 294, 179, 388, 28, 'white')
      label('P O W E R  U N I T', 349, 207, 298, 9, 'white')
      for (let k = 0; k < 3; k++) rect(1010 + k * 142, 166, 142, 9, nation[k])
      label(String(number), 1034, 110, 405, 94, '#040812a8', 0.23)
      label(String(number), 1030, 105, 405, 94, ink, 0.23)
      rect(820, 21, 3, 132, '#0a0d195d')
      for (let i = 0; i < 4; i++) rect(863, 54 + i * 21, 9, 3, '#2223238c')
      for (let k = 0; k < 3; k++) {
        const x = 528 + 83 * k
        shape(ink, x, 99, x + 52, 67, x + 100, 67, x + 45, 99)
      }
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
      seam(630, 161, 791, 1)
      seam(645, 84, 770, 1)
      if (navy) shape('#ffcc09', 512, 168, 1536, 168, 1470, 256, 578, 256)
      if (scarlet) shape('#f7e6e0', 644, 222, 1404, 222, 1404, 242, 644, 242)
      label(String(number), 794, 116, 450, 52, '#1c121f66', 0.2)
      label(String(number), 784, 113, 450, 52, ink, 0.2)
      label('R E D L I N E', 829, 151, 399, 8, navy ? '#17172b' : ink)
      for (const n of [556, 1452]) for (let j = 0; j < 11; j++) rect(n, 15 + 20 * j, 7, 1.4, '#1719239f')
      for (let j = 0; j < 3; j++) rect(872 + 100 * j, 32, 100, 3, nation[j])
      label(works, 825, 52, 403, 11, ink)
      rect(772, 68, 498, 0.9, '#14141b9c')
      label('ORBIT', 843, 209, 363, 10, silverTeam ? 'white' : navy ? '#211932' : ink)
      label('R / GP', 860, 232, 335, 8, scarlet || navy ? '#1a2123' : silverTeam ? 'white' : ink)
      for (const x of [670, 1387]) {
        for (const y of [65, 101, 125, 148, 187]) rect(x - 6, y, 12, 1.7, '#161b245f')
      }
      for (let i = 0; i < 3; i++) {
        const x = 874 + i * 105
        shape(navy || pink ? '#1e2d49' : pin, x, 197, x + 65, 179, x + 150, 179, x + 90, 197)
      }
    })
    panel(4, pink || color === '#f4f6ff' ? stripe : belly, () => {
      shape(base, 0, 0, 371, 0, 139, 256, 0, 256)
      shape(stripe, 379, 0, 438, 0, 216, 256, 151, 256)
      shape(base, 2048, 0, 1882, 0, 1645, 256, 2048, 256)
      shape(stripe, 1870, 0, 1810, 0, 1580, 256, 1636, 256)
      label(
        title.length <= 8 ? title.split('').join(' ') : title,
        418,
        124,
        1190,
        121,
        pink ? belly : '#fcfcfc',
        0,
      )
      for (const x of [100, 1870]) for (let i = 0; i < 3; i++) rect(x, 35 + i * 88, 13, 11, '#05070b97')
      rect(0, 243, 2048, 4, '#cedaf7a6')
      rect(0, 11, 2048, 3, '#f2f7f04d')
      for (const x of [39, 1778]) {
        for (let j = 0; j < 3; j++) rect(x + j * 67, 211, 67, 7, nation[j])
      }
      for (const x of [167, 1880]) insignia(x, 102, 77, ink)
      for (let i = 0; i < 16; i++) rect(302 + i * 95, 224, 5, 5, '#e4e5e67d')
    })
    panel(5, navy ? pin : base, () => {
      shape(belly, 0, 0, 695, 0, 195, 256, 0, 256)
      shape(stripe, 741, 0, 805, 0, 268, 256, 226, 256)
      label(works, 596, 122, 978, 67, ink, 0.13)
      label('M O T O R S P O R T', 721, 176, 689, 18, ink)
      for (const x of [613, 1618]) {
        for (const y of [71, 185]) rect(x, y, 17, 8, '#12151b87')
      }
      for (let i = 0; i < 3; i++) rect(631 + i * 287, 207, 287, 7, nation[i])
    })
    panel(7, base, () => {
      rect(0, 0, 2048, 9, stripe)
      label(title, 366, 53, 1310, 48, ink)
      // Neutral technical sponsor marking for cooling ducts and shoulders.
      rect(0, 96, 2048, 160, belly)
      insignia(193, 175, 172, stripe)
      label('V E C T O R', 387, 179, 1156, 80, '#faf9f6')
      for (let j = 0; j < 3; j++)
        shape(stripe, 1594 + 109 * j, 223, 1685 + 109 * j, 135, 1734 + 109 * j, 135, 1647 + 109 * j, 223)
    })
  })
}
