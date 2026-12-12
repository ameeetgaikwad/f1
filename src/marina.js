import * as THREE from 'three'
import { Batch } from './venue-batch.js'
import { locate } from './track.js'

const trim = 0xe4ecf4
const gelcoat = 0xf4f5f1
const glass = 0x213646
const chrome = 0x9daeba
const teak = 0xbf9070
const waterY = -2.2
const whiteDome = 0xf8fafc

// Local +Z is out to sea. Bow, cabin and rail details all use the same frame.
class Fleet extends Batch {
  at(x, z, angle = 0, scale = 1) {
    this.x = x
    this.z = z
    this.scale = scale
    this.sin = Math.sin(angle) * scale
    this.cos = Math.cos(angle) * scale
  }
  vertex(x, y, z) {
    this.xyz.push(
      this.x + this.cos * x + this.sin * z,
      waterY + y * this.scale,
      this.z + this.cos * z - this.sin * x,
    )
  }
}

function hull(boat, paint, sailing) {
  const sections = sailing
    ? [
        [0, 1.5],
        [3, 2.3],
        [8, 2.6],
        [13, 2],
        [18, 0.045],
      ]
    : [
        [0, 3.6],
        [4, 4.15],
        [19, 4.15],
        [24, 3.75],
        [29, 2.3],
        [33, 0.08],
      ]
  const bow = sections.at(-1)[0]
  const point = ([z, w], level, side) => {
    const rise = Math.pow(z / bow, 5) * (sailing ? 0.28 : 1.22)
    const y = (sailing ? 1.48 : 2.56) + rise
    return [w * side * [0.72, 0.93, 1, 1][level], [-0.78, 0.58, y - 0.26, y][level], z]
  }
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1],
      b = sections[i]
    for (let side of [-1, 1]) {
      for (let h = 0; h < 3; h++) {
        boat.quad(
          point(a, h, side),
          point(b, h, side),
          point(b, h + 1, side),
          point(a, h + 1, side),
          [0x435465, paint, trim][h],
        )
      }
    }
    boat.quad(point(a, 3, -1), point(a, 3, 1), point(b, 3, 1), point(b, 3, -1), teak)
  }
  for (let h = 0; h < 3; h++) {
    const s = sections[0]
    boat.quad(
      point(s, h, -1),
      point(s, h, 1),
      point(s, h + 1, 1),
      point(s, h + 1, -1),
      [0x435465, paint, trim][h],
    )
  }
}

// Wraparound glazing and slightly raked bridge faces.
function deck(boat, z, depth, h, w) {
  const front = h + 2.15
  boat.box(0, h + 0.14, z + depth / 2, 2 * w, 0.28, depth, gelcoat)
  boat.box(0, h + 0.65, z + depth / 2 + 1.2, w * 1.78, 0.88, depth - 3, trim)
  const a = z + 2.67,
    b = z + depth - 0.2
  for (let side of [-1, 1]) {
    boat.quad(
      [w * 0.9 * side, h + 0.94, a],
      [w * 0.9 * side, h + 0.94, b],
      [w * 0.79 * side, front, b - 2.1],
      [w * 0.79 * side, front, a],
      glass,
    )
    const x = w * 0.9 * side
    boat.beam([x, h + 0.94, a], [x * 0.88, front, a], 0.22, gelcoat)
    boat.beam([x, h + 0.94, b], [x * 0.88, front, b - 2.1], 0.2, trim)
    boat.beam([w * side, h + 0.15, z + 0.3], [w * 0.77 * side, front, z + 1.5], 0.21, gelcoat, 0.47)
    boat.quad([x, h + 0.3, z], [x, h + 0.3, a], [x, h + 0.72, a], [x, h + 0.72, z], trim)
  }
  for (const face of [a, b]) {
    const edge = face === b ? b - 2.1 : a
    boat.quad(
      [-w * 0.9, h + 0.94, face],
      [w * 0.9, h + 0.94, face],
      [w * 0.79, front, edge],
      [-w * 0.79, front, edge],
      glass,
    )
    boat.beam([0, h + 0.88, face], [0, front, edge], 0.095, trim)
  }
  // Teak aft sun deck and safety rail.
  boat.box(0, h + 0.29, z + 1.39, w * 1.87, 0.075, 2.61, teak)
  boat.box(0, h + 0.91, z, 2 * w, 0.075, 0.09, chrome)
  for (const side of [-1, 0, 1]) boat.box(side * w, h + 0.55, z, 0.06, 0.67, 0.06, chrome)
  boat.box(0, front + 0.16, z + depth / 2 - 0.47, 1.87 * w, 0.32, depth - 1.62, gelcoat)
}

function radome(boat, x, y, z) {
  const p = (a, r, h) => [x + r * Math.cos((a * Math.PI) / 3), y + h, z + r * Math.sin((a * Math.PI) / 3)]
  for (let k = 0; k < 6; k++) {
    boat.quad(p(k, 0.41, -0.33), p(k + 1, 0.41, -0.33), p(k + 1, 0.41, 0.08), p(k, 0.41, 0.08), trim)
    boat.quad(p(k, 0.41, 0.08), p(k + 1, 0.41, 0.08), p(k + 1, 0.17, 0.39), p(k, 0.17, 0.39), whiteDome)
  }
}

function yacht(boat, random, large) {
  const color = [0xf4f5f1, 0xe6e9e2, 0x2f4961, 0xedecea, 0x74828a][Math.floor(random() * 5)]
  hull(boat, color, false)
  boat.box(0, 0.7, -0.4, 7.14, 0.32, 1.16, teak)
  boat.box(0, 1.58, -0.025, 4.45, 1.04, 0.08, glass)
  for (let side of [-1, 1]) {
    boat.beam([side * 2.92, 0.66, -0.94], [side * 2.92, 2.59, 1.8], 0.96, gelcoat, 0.34)
    boat.box(side * 4.16, 1.48, 11, 0.09, 0.61, 13, glass)
    boat.box(side * 4.09, 3.15, 14, 0.078, 0.093, 19, chrome)
    for (let z of [5, 14, 23]) boat.box(side * 4.09, 2.86, z, 0.065, 0.65, 0.066, chrome)
  }
  const depth = 17 + random() * 5
  deck(boat, 1, depth + 3, 2.52, 3.99)
  if (large) deck(boat, 3.21, depth - 2, 4.99, 3.44)

  const h = large ? 7.49 : 5.01
  const bridge = large ? 10.72 : 13
  boat.box(0, h + 0.6, bridge, 5.1, 1.22, 5.83, glass)
  boat.box(0, h + 1.24, bridge - 0.86, 5.94, 0.24, 6.9, gelcoat)
  const cushions = random() > 0.55 ? 0x1a3a57 : 0xcbb995
  boat.box(0, h + 0.4, bridge - 5.61, 4.98, 0.84, 1.27, cushions)
  if (cushions === 0x1a3a57) {
    boat.quad(
      [-2.8, h + 1.74, bridge - 8],
      [2.8, h + 1.74, bridge - 8],
      [2.8, h + 1.27, bridge - 4],
      [-2.8, h + 1.27, bridge - 4],
      cushions,
    )
    for (const side of [-1, 1]) boat.box(side * 2.72, h + 0.83, bridge - 8, 0.08, 1.72, 0.08, chrome)
  }
  boat.beam([0, h + 1.34, bridge], [0, h + 4.04, bridge - 1], 0.51, trim, 1.28)
  boat.box(0, h + 3.87, bridge - 1, 3.6, 0.23, 0.54, gelcoat)
  boat.box(0, h + 5.03, bridge - 1, 0.11, 2.55, 0.1, chrome)
  for (const x of [-1.24, 1.24]) {
    boat.box(x, h + 2.35, bridge - 1, 0.09, 2.18, 0.13, chrome)
    radome(boat, x, h + 3.25, bridge - 1)
  }
  // Stern ensign with a red upper stripe.
  boat.box(0, 3.4, -0.02, 0.074, 2.16, 0.08, chrome)
  for (let i = 0; i < 2; i++) {
    const y = 4.46 - i * 0.33
    boat.quad(
      [0, y, 0],
      [1.13, y - 0.31, -0.4],
      [1.13, y - 0.64, -0.4],
      [0, y - 0.33, 0],
      i ? trim : 0xdd2026,
    )
  }
}

function sloop(boat, underSail) {
  hull(boat, gelcoat, true)
  boat.box(0, 1.71, 8.3, 3.64, 0.46, 7.42, trim)
  boat.box(0, 2.2, 8.3, 3.47, 0.61, 6.81, glass)
  boat.box(0, 2.56, 8.3, 3.68, 0.18, 6.92, gelcoat)
  boat.box(0, 12.3, 10, 0.19, 20, 0.22, chrome)
  boat.box(0, 3.63, 6, 0.23, 0.25, 8, chrome)
  for (let side of [-1, 1]) {
    boat.beam([side * 2.32, 1.53, 8], [0, 21.9, 10], 0.041, chrome)
    boat.beam([side * 1.71, 1.5, 1], [side * 1.71, 3.12, 2], 0.085, chrome)
    boat.box(0, 8 + side * 4, 10, 4.1, 0.12, 0.16, chrome)
  }
  boat.box(0, 3.12, 2.9, 3.72, 0.12, 2.29, 0x233d59)
  boat.beam([0, 1.61, 17.92], [0, 21.83, 10], 0.045, chrome)
  if (underSail) {
    for (const [base, z, c] of [
      [3.9, 2, gelcoat],
      [2.3, 17.7, trim],
    ]) {
      boat.quad([0, base, 10], [0.74, base, z], [0.86, base + 7, (z + 10) / 2], [0, 21.9, 10], c)
    }
  } else {
    boat.box(0, 3.92, 6.2, 0.58, 0.54, 7.22, 0x2e4760)
  }
}

function dock(boat, a, b) {
  const length = b - a
  const start = locate(a, -11.5),
    end = locate(b, -11.5)
  const angle = Math.atan2(start.z - end.z, end.x - start.x)
  boat.at((start.x + end.x) / 2, (start.z + end.z) / 2, angle)
  boat.box(0, 0.41, 0, length, 0.82, 3.55, 0x59636a)
  boat.box(0, 0.88, 0, length, 0.13, 3.6, teak)
  for (let i = 3; i < length; i += 6) {
    boat.box(i - length / 2, 0.86, 1.5, 0.41, 1.72, 0.41, glass)
    boat.box(i - length / 2, 1.71, 1.5, 0.45, 0.13, 0.45, trim)
  }
}

export function addMarina(scene) {
  let seed = 943103
  const random = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296
  const paint = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true })

  // Short piers follow the shore between Tabac, Piscine and La Rascasse.
  for (const [start, end] of [
    [2151, 2336],
    [2396, 2502],
    [2572, 2676],
    [2734, 2840],
  ]) {
    const fleet = new Fleet()
    for (let s = start; s < end; s += 18) dock(fleet, s, Math.min(s + 18, end))
    for (let s = start + 8; s < end - 4;) {
      const q = locate(s, -15.1)
      const sail = random() < 0.29
      const scale = sail ? 0.81 + random() * 0.32 : 0.81 + random() * 0.46
      const next = locate(s + 9, -15.1)
      // Align the bow with the local normal, and allow extra clearance in bends.
      const turn = Math.abs(Math.sin(q.angle - next.angle))
      fleet.at(q.x, q.z, -Math.PI / 2 - q.angle, scale)
      if (sail) sloop(fleet, false)
      else yacht(fleet, random, scale > 1.09)
      s += Math.max(11.5, scale * 10.5) + 56 * turn
    }
    fleet.build(scene, paint)
  }

  const offshore = new Fleet()
  for (let i = 0; i < 17; i++) {
    const q = locate(1530 + i * 24, -62 - random() * 71 - (i % 2) * 92)
    offshore.at(q.x, q.z, random() * 6.28, 0.8 + random() * 0.66)
    if (i % 3 === 1) yacht(offshore, random, true)
    else sloop(offshore, true)
  }
  offshore.build(scene, paint, false)
}
