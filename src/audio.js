import { gearInfo, engineSpeed } from './sim.js'
import { LENGTH, wrap } from './track.js'

const clamp = (v) => Math.max(0, Math.min(1, v))
const outputLevel = 0.4
import { lamps as lights } from './start.js'
let engine,
  muted = false

// A four-stroke V6 has six combustion pulses over two crank revolutions.
// Staggered phase and small differences in each pulse give the lower orders
// some weight. The hot exhaust and the filtered intake have distinct spectra.
function motorWave(ctx, intake) {
  const real = new Float32Array(49)
  const imag = new Float32Array(49)
  const pulses = [1, 0.76, 0.92, 0.81, 0.98, 0.68]
  for (let i = 1; i < real.length; i++) {
    const damping = Math.exp(-i / (intake ? 8 : 21))
    for (let j = 0; j < 6; j++) {
      const phase = i * ((Math.PI * j) / 3 + 0.016 * Math.sin(2.4 * j)) + 0.035 * i ** 1.5
      const a = damping * pulses[j] * (intake && j % 2 ? 0.24 : 1)
      real[i] += a * Math.cos(phase)
      imag[i] += a * Math.sin(phase)
    }
  }
  return ctx.createPeriodicWave(real, imag)
}

function mix(ctx) {
  function gain(to, value = 0) {
    const n = ctx.createGain()
    n.gain.value = value
    n.connect(to)
    return n
  }
  function filter(to, type, hz, q = 0.7) {
    const n = ctx.createBiquadFilter()
    n.type = type
    n.frequency.value = hz
    n.Q.value = q
    n.connect(to)
    return n
  }
  function osc(to, wave, hz) {
    const n = ctx.createOscillator()
    if (wave) n.setPeriodicWave(wave)
    n.frequency.value = hz
    n.connect(to)
    n.start()
    return n
  }
  const master = gain(ctx.destination, muted ? 0 : outputLevel)
  const limit = ctx.createDynamicsCompressor()
  limit.threshold.value = -12
  limit.knee.value = 9
  limit.ratio.value = 5
  limit.attack.value = 0.003
  limit.release.value = 0.15
  limit.connect(master)
  const gate = gain(filter(limit, 'highpass', 42))
  const track = gain(gate, 1)

  // Use one shared noise buffer with independent offsets for each source.
  const buffer = ctx.createBuffer(1, 2 * ctx.sampleRate, ctx.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  function hiss(to) {
    const n = ctx.createBufferSource()
    n.buffer = buffer
    n.loop = true
    n.connect(to)
    n.start(0, Math.random())
  }

  const ignition = gain(track, 1)
  const load = gain(ignition),
    bore = filter(load, 'lowpass', 1600)
  const wave = motorWave(ctx, false)
  const exhaust = osc(bore, wave, 35)
  const intake = osc(gain(ignition, 0.13), motorWave(ctx, true), 35)
  const turbulence = gain(bore)
  hiss(filter(turbulence, 'bandpass', 1090, 0.78))
  // Small stochastic pitch fluctuations, shared by the two motor layers.
  const wobble = gain(exhaust.detune, 230)
  wobble.connect(intake.detune)
  hiss(filter(wobble, 'lowpass', 58))
  const turbo = gain(track)
  const whistle = osc(turbo, null, 750)
  const air = gain(track)
  hiss(filter(filter(air, 'lowpass', 1100), 'highpass', 105))
  const tyre = gain(track),
    slip = filter(tyre, 'bandpass', 1200, 1.9)
  hiss(slip)
  const squeal = osc(gain(tyre, 0.18), null, 830)
  hiss(filter(gain(squeal.detune, 730), 'lowpass', 240))
  const gravel = gain(track)
  hiss(filter(gravel, 'lowpass', 470))

  const side = ctx.createStereoPanner()
  side.connect(track)
  const other = gain(side)
  const rival = osc(filter(other, 'lowpass', 2150), wave, 35)

  // Asymmetric wall reflections spread to either side in the tunnel. The
  // feedback paths are low-passed to soften each successive reflection.
  const walls = gain(filter(gate, 'lowpass', 3750))
  for (const pan of [-0.7, 0.7]) {
    const panner = ctx.createStereoPanner()
    panner.pan.value = pan
    panner.connect(walls)
    const delay = ctx.createDelay(0.15)
    delay.delayTime.value = pan < 0 ? 0.058 : 0.089
    track.connect(delay)
    delay.connect(panner)
    delay.connect(filter(gain(delay, 0.41), 'lowpass', 2450))
  }

  const now = () => ctx.currentTime
  const glide = (param, value, time = 0.04) => param.setTargetAtTime(value, now(), time)
  function pulse(go) {
    const t = now(),
      n = ctx.createOscillator(),
      a = gain(gate)
    n.frequency.value = go ? 1090 : 708
    const end = t + (go ? 0.29 : 0.104)
    a.gain.linearRampToValueAtTime(0.134, t + 0.005)
    a.gain.setValueAtTime(0.134, end - 0.035)
    a.gain.exponentialRampToValueAtTime(0.0001, end)
    n.connect(a)
    n.start(t)
    n.stop(end)
  }
  function burst(hz, volume, length) {
    const t = now(),
      n = ctx.createBufferSource(),
      a = gain(track)
    n.buffer = buffer
    n.connect(filter(a, 'lowpass', hz))
    a.gain.linearRampToValueAtTime(volume, t + 0.004)
    a.gain.exponentialRampToValueAtTime(0.0001, t + length)
    n.start(t)
    n.stop(t + length)
  }

  let lastHit = 0,
    lastThud = 0,
    lastTick = null,
    gear = 0,
    impact = 0,
    lastShift = -1
  function update(car, cars, input, tick) {
    if (lastTick === null) {
      glide(gate.gain, 1, 0.045)
      lastTick = tick - 1
    }
    if (lights.some((t) => t > lastTick && t <= tick)) pulse(tick >= 0)
    // A corrected network tick can move backwards through the start.
    lastTick = Math.max(lastTick, tick)
    const { gear: next } = gearInfo(car.v)
    const throttle = clamp(input.gas || 0) * (1 - clamp(input.brake || 0))
    const velocity = clamp(car.v / 94)
    const revs = engineSpeed(car)
    const hz = revs / 120
    if (gear && next !== gear && now() - lastShift > 0.1 && car.v > 10) {
      lastShift = now()
      const up = next > gear
      ignition.gain.cancelScheduledValues(lastShift)
      ignition.gain.setTargetAtTime(up ? 0.21 : 0.54, lastShift, 0.007)
      ignition.gain.setTargetAtTime(1, lastShift + 0.047, 0.02)
      burst(up ? 640 : 1200, up ? 0.38 : 0.25, 0.13)
    }
    gear = next
    if (car.impact > impact + 0.14 || (car.hits !== lastHit && car.impact > 0.28)) {
      burst(300, 1.65 * car.impact, 0.41)
      burst(4600, 0.68 * car.impact, 0.16)
      if (car.impact > 0.48) burst(1800, 0.52 * car.impact, 0.58)
    }
    lastHit = car.hits
    if (
      car.damage.slice(3, 7).some((v) => v >= 0.6) &&
      !car.repair &&
      car.v > 1 &&
      now() - lastThud > 2.16 / car.v
    ) {
      burst(260, 0.36, 0.08)
      burst(1500, 0.11, 0.06)
      lastThud = now()
    }
    impact = car.impact || 0
    glide(exhaust.frequency, hz, 0.021)
    glide(intake.frequency, hz, 0.021)
    glide(wobble.gain, 220 - 112 * velocity, 0.09)
    glide(load.gain, 0.16 + throttle * 0.184 + velocity * 0.025)
    glide(bore.frequency, 920 + 1550 * throttle + 1080 * velocity)
    glide(turbulence.gain, 0.102 + 0.26 * throttle)
    glide(whistle.frequency, 570 + revs * 0.113, 0.19)
    glide(turbo.gain, 0.009 * throttle * velocity, 0.13)
    glide(air.gain, 0.028 * velocity + 0.24 * velocity ** 1.9, 0.12)
    const skid = clamp(car.skid || 0) * clamp(car.v / 12)
    glide(slip.frequency, 1100 + 530 * skid)
    glide(squeal.frequency, 790 + 260 * skid + 110 * velocity, 0.08)
    glide(tyre.gain, 0.21 * skid, 0.055)
    glide(gravel.gain, (car.off ? 0.41 * velocity : 0) + 0.24 * car.kerb)
    const s = wrap(car.s)
    glide(walls.gain, s > 1492 && s < 1806 ? 0.32 : 0.025, 0.112)

    let closest = 55,
      nearby,
      along
    for (const c of cars) {
      if (c.i === car.i || c.finish) continue
      const dz = wrap(c.s - car.s + LENGTH / 2) - LENGTH / 2
      const range = Math.hypot(dz, c.d - car.d)
      if (range < closest) {
        closest = range
        nearby = c
        along = dz
      }
    }
    if (nearby) {
      const approach = ((car.v - nearby.v) * along) / Math.max(closest, 1)
      const pitch = engineSpeed(nearby) / 120
      glide(rival.frequency, (pitch * 1.014 * 343) / (343 - approach), 0.067)
      glide(side.pan, Math.tanh((nearby.d - car.d) / 5), 0.075)
    }
    glide(other.gain, 0.13 * (1 - closest / 55) ** 2, 0.09)
  }
  function stop() {
    if (lastTick === null) return
    glide(gate.gain, 0, 0.029)
    lastTick = null
    gear = impact = 0
    lastShift = -1
  }
  return { ctx, update, stop, mute: (enabled) => glide(master.gain, enabled ? 0 : outputLevel, 0.023) }
}

export const sound = {
  unlock() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext
    if (!Context) return
    try {
      engine ??= mix(new Context({ latencyHint: 'interactive' }))
      if (engine.ctx.state !== 'running') engine.ctx.resume().catch(() => {})
    } catch {
      // A device can refuse an audio session. Driving remains available.
    }
  },
  mute(enabled) {
    muted = enabled
    engine?.mute(enabled)
  },
  update(car, cars, input, tick) {
    if (car && !car.finish) engine?.update(car, cars, input, tick)
    else engine?.stop()
  },
  stop() {
    engine?.stop()
  },
}
