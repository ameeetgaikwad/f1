// Only presentation is predicted. The server owns the start sequence, contact,
// lap validity, service and classification. Retain the user's real input times
// so that a turn or paddle press in flight is not lost at the next snapshot.
import { DT } from './race.js'
import { sample } from './track.js'
import { step } from './sim.js'

const wrapAngle = (x) => Math.atan2(Math.sin(x), Math.cos(x))
const moving = (c) =>
  c.start === 'away' && !c.repair && !c.pitService && !c.pitApproach && !c.finish && !c.wrecked
const cap = 0.23

export function controlHistory() {
  const samples = []
  let sequence = 0
  function record(control, now) {
    const inputId = ++sequence
    samples.push({ inputId, control: { steer: 0, gas: 0, brake: 0, ...control }, at: now * 0.001 })
    if (samples.length > 36) samples.shift()
    return inputId
  }
  function replay(authority, now, snapshotAge) {
    const time = now * 0.001
    const at = samples.findIndex((s) => s.inputId === authority.inputId)
    if (at < 0 || !moving(authority) || authority.impact > 0.15)
      return { pose: authority, seconds: snapshotAge }
    // heldFor counts server steps already driven using the acknowledged
    // input. Simulate the remaining part of that press, then newer inputs.
    const from = samples[at].at + (authority.heldFor || 0) * DT
    const seconds = Math.max(0, Math.min(cap, time - from))
    let t = time - seconds,
      i = at
    const pose = { ...authority }
    while (time - t > 1e-6) {
      let shift = 0
      while (i + 1 < samples.length && samples[i + 1].at <= t + 1e-6) {
        i++
        shift = shift || samples[i].control.shift || 0
      }
      const dt = Math.min(DT, (samples[i + 1]?.at ?? time) - t, time - t)
      step(pose, { ...samples[i].control, shift }, dt)
      // A predicted contact may disagree with a nearby car or a late
      // steering packet. Show collision consequences only on confirmation.
      if (pose.hits !== authority.hits) return { pose: authority, seconds: 0 }
      t += dt
    }
    return { pose, seconds }
  }
  return {
    record,
    replay,
    clear() {
      samples.length = 0
      sequence = 0
    },
  }
}

function opponent(a, seconds) {
  if (!moving(a) || a.impact > 0.05) return a
  const p = sample(a.s),
    direction = a.hdg + a.slip
  const distance = a.v * seconds
  const s = a.s + (distance * Math.cos(direction)) / Math.max(0.55, 1 - a.d * p.k)
  const hdg = wrapAngle(a.hdg + p.angle + a.yaw * seconds - sample(s).angle)
  return { ...a, s, d: a.d + distance * Math.sin(direction), hdg }
}

export function present(state, local, snapshot, history, now, packetAt, dt, input) {
  const age = Math.max(0, Math.min(0.18, (now - packetAt) * 0.001))
  // A client must never predict the secret final hold or lights-out.
  state.tick = snapshot.tick < 0 ? snapshot.tick : snapshot.tick + Math.floor(age / DT)
  const alpha = 1 - Math.exp(-dt * 22)
  const { pose, seconds } = history.replay(snapshot.cars[local.i], now, age)
  for (const c of state.cars) {
    const a = snapshot.cars[c.i]
    if (a === c) continue
    const mine = c === local
    const target = mine ? pose : opponent(a, seconds)
    const continuous =
      moving(a) && moving(c) && a.hits === c.hits && a.ghost <= c.ghost + 0.1 && Math.abs(target.s - c.s) < 13
    if (!continuous) {
      Object.assign(c, a)
      continue
    }
    // Follow inertia between packets, then ease out small discrepancies.
    // Correct large discrepancies, new damage and resets immediately.
    const last = { ...c }
    if (mine) {
      let t = Math.min(0.1, dt)
      while (t > 1e-6) {
        const h = Math.min(t, DT)
        step(last, input, h)
        t -= h
      }
    } else Object.assign(last, opponent(last, dt))
    const gain =
      Math.abs(last.s - target.s) > 4 || Math.abs(last.d - target.d) > 2 || last.hits !== a.hits ? 1 : alpha
    Object.assign(c, a)
    for (const key of ['s', 'd', 'v', 'steer', 'yaw', 'slip'])
      c[key] = last[key] + (target[key] - last[key]) * gain
    c.hdg = wrapAngle(last.hdg + wrapAngle(target.hdg - last.hdg) * gain)
    if (mine) {
      for (const key of [
        'gear',
        'rev',
        'shiftTime',
        'limiter',
        'throttle',
        'brake',
        'ax',
        'ay',
        'wheelSlip',
        'spin',
        'lockup',
        'skid',
        'kerb',
        'rough',
        'surface',
      ])
        c[key] = target[key]
    }
  }
}
