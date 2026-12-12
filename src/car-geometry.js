import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
export const TAU = Math.PI * 2
const { sin, cos, abs } = Math
export const dark = '#14161c',
  carbon = '#252830',
  silver = '#b3bcc2',
  black = '#06070a'

// A ruled surface between columns of coordinates. Duplicated edge vertices
// let an aerofoil, its side and the neighbouring flaps catch light separately.
export function surface(rows, cols, sample, tex) {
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
export const uvPanel = (row, u, v) => [0.003 + 0.994 * u, 1 - (row + 0.01 + 0.98 * v) / 8]
export const V = (p) => new THREE.Vector3(...p)

// Shape-preserving interpolation along the car's length. Generating
// intermediate cross-sections avoids faceted reflections and preserves the
// small radii around the sidepod inlet and rear of the engine cover.
function smoothSections(rows) {
  const out = []
  const slope = (i, k) => ((rows[i + 1][k] || 0) - (rows[i][k] || 0)) / (rows[i + 1][0] - rows[i][0])
  const tangent = (i, k) => {
    if (!i || i === rows.length - 1) return 0
    const a = slope(i - 1, k),
      b = slope(i, k)
    return a * b > 0 ? (2 * a * b) / (a + b) : 0
  }
  for (let i = 0; i < rows.length - 1; i++) {
    out.push(rows[i])
    const span = rows[i + 1][0] - rows[i][0]
    const pieces = span < 0.012 ? 1 : Math.min(5, Math.ceil(span / 0.074) + 1)
    for (let j = 1; j < pieces; j++) {
      const t = j / pieces
      const section = [rows[i][0] + t * span]
      for (let k = 1; k < 6; k++) {
        const a = rows[i][k] || 0,
          b = rows[i + 1][k] || 0
        section.push(
          a +
            (b - a) * t * t * (3 - 2 * t) +
            span * t * (1 - t) * ((1 - t) * tangent(i, k) - t * tangent(i + 1, k)),
        )
      }
      out.push(section)
    }
  }
  out.push(rows.at(-1))
  return out
}

export function geometryBatch(detail) {
  const batches = {}
  // Wings and the four wishbones move independently of the survival cell.
  let part = ''
  const add = (name, g, tint = 0xffffff) => {
    if (name === 'steering') {
      for (let i = 0; i < g.attributes.uv.count; i++) g.attributes.uv.setXY(i, 0.125, 0.125)
    } else if (name === 'label') name = 'steering'
    if (typeof name === 'number') {
      // Columns 0..3 in the first row are the solid paint swatches.
      for (let j = 0; j < g.attributes.uv.count; j++) g.attributes.uv.setXY(j, (name + 0.5) / 4, 1 - 0.5 / 8)
      name = 'paint'
    }
    const tone = new THREE.Color(tint)
    const col = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < col.length; i += 3) tone.toArray(col, i)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    // A few silver screws don't need their own material on every upright
    // and front flap. They keep their colour in that part's hardware batch.
    if ((part && name === 'metal') || (!detail && ['driver', 'metal', 'visor'].includes(name)))
      name = 'carbon'
    ;(batches[part ? part + ':' + name : name] ??= []).push(g)
  }
  function box(name, pos, dim, tint, rot = 0) {
    add(name, new THREE.BoxGeometry(...dim).rotateX(rot).translate(...pos), tint)
  }
  function ball(name, pos, dim, tint) {
    const n = detail ? (Math.max(...dim) > 0.08 ? 20 : 12) : 10
    add(name, new THREE.SphereGeometry(1, n, n / 2 + 1).scale(...dim).translate(...pos), tint)
  }
  function arm(name, p1, p2, r, tint, r2 = r, n = detail ? (r < 0.006 ? 6 : 9) : 5) {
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
    const steps = detail
      ? Math.min(24, Math.max(points.length * 2, Math.ceil(curve.getLength() / 0.031)))
      : 10
    const sides = detail ? (r < 0.005 ? 5 : r < 0.01 ? 7 : 10) : 5
    add(name, new THREE.TubeGeometry(curve, steps, r, sides), tint)
  }
  // Sections [distance, half width, bottom, top, sideways centre, bottom taper].
  // The exponent gives the radiused-square sections used on the monocoque.
  const signed = (p, n) => Math.sign(p) * Math.pow(abs(p), n)
  function body(name, sections, power = 0.75, row = 0, side = 0, tint = 0xffffff) {
    if (detail && sections.length > 3) sections = smoothSections(sections)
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
    const segments = detail ? (row ? 44 : name === 'fabric' ? 24 : 32) : row ? 16 : 12
    const n = sections.length - 1
    // Seam underneath. Nose graphics face a camera in front of the car.
    const g = surface(
      n,
      segments,
      (_, b, i) => at(i, b - 0.5),
      (_, b, i) => {
        const v = (sections[i][0] - start) / (end - start)
        if (row === 3) return uvPanel(3, 1 - b, 1 - v)
        if (side) {
          const y = at(i, b - 0.5)[1]
          const incline = 0.122 * Math.max(0, sections[i][0])
          return uvPanel(
            row,
            side === 1 ? 1 - v : v,
            THREE.MathUtils.clamp((0.66 - y - incline) / 0.46, 0, 1),
          )
        }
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
      if (name === 'driver') g.attributes.uv.setX(k, 2)
      col.setXYZ(k, col.getX(k) * shade, col.getY(k) * shade, col.getZ(k) * shade)
    }
    // Project vents and small details onto this exact skin, including its
    // taper. Using the same stations as the mesh prevents floating decals.
    return (z, angle, standOff = 0) => {
      let i = 0
      while (i < n - 1 && sections[i + 1][0] < z) i++
      const a = at(i, angle / TAU),
        b = at(i + 1, angle / TAU)
      const t = (z - a[2]) / (b[2] - a[2])
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]) + standOff, z]
    }
  }

  return {
    detail,
    add,
    arm,
    ball,
    box,
    pipe,
    body,
    // Moving components can have several finishes, merged independently.
    select(name) {
      part = name
    },
    merge() {
      return Object.fromEntries(Object.entries(batches).map(([key, list]) => [key, mergeGeometries(list)]))
    },
  }
}
