import { LENGTH, locate, wrap } from './track.js'
import { strike } from './damage.js'

const unit = (v) => Math.max(0, Math.min(1, v))
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v))
const width = 1.025,
  length = 2.575
const extent = (long, cross) => length * Math.abs(long) + width * Math.abs(cross)

// Oriented hull against the two Armco rails. A turned car makes contact
// with the wing or rear corner before its centre reaches the verge.
export function rails(c) {
  if (Math.abs(c.d) < 4.15) return
  const side = Math.sign(c.d)
  const forward = side * Math.sin(c.hdg),
    across = side * Math.cos(c.hdg)
  const limit = 7 - (Math.abs(forward) * (forward > 0 ? 2.75 : 2.38) + Math.abs(across))
  if (Math.abs(c.d) <= limit) return
  c.d = side * limit
  const normal = Math.sin(c.hdg + c.slip) * side
  const end = Math.abs(forward) < 0.038 ? 0 : Math.sign(forward)
  const speed = Math.max(0, c.v * normal + end * 2 * c.yaw * side * Math.cos(c.hdg))
  if (speed < 0.01) return
  strike(c, speed, Math.abs(across) < 0.29 ? 0 : Math.sign(across), end)
  const tangent = Math.cos(c.hdg + c.slip)
  const residual = Math.max(0, Math.abs(tangent) * c.v - speed * 0.38 - Math.min(c.v * 0.05, 0.16))
  c.v = Math.min(c.v, residual)
  const parallel = tangent < 0 ? Math.PI : 0
  c.hdg = angle(parallel + angle(c.hdg - parallel) * 0.38)
  c.slip = -angle(c.hdg - parallel) * 0.96
  c.yaw = -side * Math.min(0.33, speed * 0.018) * Math.sign(tangent)
}

function hull(c) {
  const p = locate(c.s, c.d),
    a = p.angle + c.hdg
  return {
    c,
    p,
    x: Math.sin(a),
    z: -Math.cos(a),
    vx: c.v * Math.sin(a + c.slip),
    vz: -c.v * Math.cos(a + c.slip),
  }
}
function translate({ c, p }, x, z) {
  const ca = Math.cos(p.angle),
    sa = Math.sin(p.angle)
  c.s += (x * sa - z * ca) / Math.max(0.45, 1 - c.d * p.k)
  c.d += x * ca + z * sa
}
function push(h, nx, nz, speed, closing, depth, other) {
  const { c, x, z, p } = h
  const dx = other.p.x - p.x,
    dz = other.p.z - p.z
  const relLong = dx * x + dz * z,
    relSide = dz * x - dx * z
  const end = Math.abs(relLong) > 1.28 ? Math.sign(relLong) : 0
  const side = Math.abs(relSide) > 0.46 ? Math.sign(relSide) : 0
  strike(c, closing * 0.81, side, end)
  const along = nx * x + nz * z,
    cross = nz * x - nx * z
  translate(h, -nx * depth, -nz * depth)
  // The closing car loses additional energy in the crush structures.
  c.v = Math.max(0, c.v - speed * along - Math.abs(along) * closing * 0.2)
  c.slip -= cross * Math.min(0.31, speed / Math.max(11, c.v))
  c.yaw += Math.max(-0.62, Math.min(0.62, closing * (side * along * 0.018 - end * cross * 0.047)))
  rails(c)
}
function contact(a, b) {
  const dx = b.p.x - a.p.x,
    dz = b.p.z - a.p.z
  let overlap = Infinity,
    nx,
    nz
  // Separating axes of both oriented rectangles. The minimum translation
  // vector is also the normal used for momentum and damage.
  for (const h of [a, b]) {
    for (const forward of [true, false]) {
      const x = forward ? h.x : -h.z,
        z = forward ? h.z : h.x
      const distance = x * dx + z * dz
      const radius = (v) => extent(v.x * x + v.z * z, v.x * z - v.z * x)
      const penetration = radius(a) + radius(b) - Math.abs(distance)
      if (penetration <= 0) return
      if (penetration < overlap) {
        overlap = penetration
        nx = x * (Math.sign(distance) || 1)
        nz = z * (Math.sign(distance) || 1)
      }
    }
  }
  const closing = Math.max(0, (a.vx - b.vx) * nx + (a.vz - b.vz) * nz)
  const impulse = closing * 0.55
  push(a, nx, nz, impulse, closing, overlap * 0.5, b)
  push(b, -nx, -nz, impulse, closing, overlap * 0.5, a)
}

// The shortest wrapped distance is used only for broad phase and drafting.
// Each driver retains their own lap and unwrapped timing distance.
export function collisions(cars, dt) {
  for (const c of cars) c.draft = Math.max(0, c.draft - dt * 2)
  for (let i = 0; i < cars.length; i++)
    for (let j = i + 1; j < cars.length; j++) {
      const x = cars[i],
        y = cars[j]
      if (x.ghost || y.ghost || x.repair || y.repair) continue
      const gap = wrap(y.s - x.s + LENGTH / 2) - LENGTH / 2
      const ds = Math.abs(gap)
      if (ds > 50) continue
      const [a, b] = gap > 0 ? [x, y] : [y, x]
      const dd = Math.abs(b.d - a.d)
      if (b.v > 28 && dd < 3 && ds > 4) a.draft = Math.max(a.draft, unit((50 - ds) / 35) * (1 - dd / 3))
      if (ds < 10 && dd < 6) contact(hull(a), hull(b))
    }
}
