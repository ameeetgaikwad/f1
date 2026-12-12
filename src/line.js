import { LENGTH, sample, wrap } from './track.js'

// Minimise bends in the path while keeping a margin at both barriers. Fit
// the long arcs first, then the tighter ones. The result is also the line of
// rubber on the tarmac. The player steering never reads this path.
const count = Math.ceil(LENGTH / 3),
  step = LENGTH / count
const nodes = Array.from({ length: count }, (_, i) => {
  const p = sample(i * step)
  return { ...p, cx: p.x, cz: p.z, dx: Math.cos(p.angle), dz: Math.sin(p.angle), d: 0 }
})
const get = (i) => nodes[(i + count) % count]
for (const w of [6, 4, 2, 1])
  for (let iteration = 0; iteration < 36; iteration++) {
    for (let i = 0; i < count; i++) {
      const n = nodes[i],
        a = get(i - w),
        b = get(i + w),
        c = get(i - w * 2),
        e = get(i + w * 2)
      const x = (4 * (a.x + b.x) - c.x - e.x) / 6
      const z = (4 * (a.z + b.z) - c.z - e.z) / 6
      const d = (x - n.cx) * n.dx + (z - n.cz) * n.dz
      n.d = Math.max(-3.4, Math.min(3.4, d * 0.997))
      n.x = n.cx + n.dx * n.d
      n.z = n.cz + n.dz * n.d
    }
  }
export function racingLine(s) {
  const k = wrap(s) / step,
    i = Math.floor(k)
  const a = get(i),
    b = get(i + 1)
  return a.d + (b.d - a.d) * (k - i)
}
export function lineCurvature(s) {
  const i = Math.round(wrap(s) / step)
  const a = get(i - 2),
    b = get(i),
    c = get(i + 2)
  const ux = b.x - a.x,
    uz = b.z - a.z,
    vx = c.x - b.x,
    vz = c.z - b.z
  return (2 * (ux * vz - uz * vx)) / (Math.hypot(ux, uz) * Math.hypot(vx, vz) * Math.hypot(ux + vx, uz + vz))
}
