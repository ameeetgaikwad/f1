import { LENGTH, wrap } from '../circuit/track.js'

// Original timbres. Harmonics are multiples of the combustion pulse rate.
// The low midrange carries the SUV, the small turbo has a three-beat growl.
const profiles = {
  i20: { pulses: 4, exhaust: [1, 0.53, 0.34, 0.18, 0.27, 0.12, 0.08], intake: 880 },
  vitara: { pulses: 4, exhaust: [1, 0.82, 0.18, 0.09, 0.04, 0.03], intake: 590 },
  xcent: { pulses: 4, exhaust: [0.69, 0.34, 0.73, 0.24, 0.12, 0.08, 0.11], intake: 1120 },
  venue: { pulses: 3, exhaust: [0.91, 0.39, 0.25, 0.48, 0.19, 0.13, 0.08], intake: 760 },
}
const unit = (value) => Math.max(0, Math.min(1, value))

function soundBank(ctx) {
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  const waves = {}
  for (const [id, { pulses, exhaust }] of Object.entries(profiles)) {
    const partials = new Float32Array(pulses * exhaust.length + 1)
    // One waveform spans two crank rotations. Slightly unequal firings
    // leave crank-order energy below and beside the main exhaust note.
    partials[2] = 0.21
    partials[pulses + 1] = 0.17
    partials[pulses * 2 - 1] = -0.12
    exhaust.forEach((value, i) => {
      partials[(i + 1) * pulses] = value
    })
    waves[id] = ctx.createPeriodicWave(new Float32Array(partials.length), partials)
  }
  // Leave the normal mix linear, easing short peaks when several nearby
  // engines are in phase at the start of a race.
  const output = ctx.createWaveShaper()
  output.curve = Float32Array.from({ length: 1025 }, (_, i) => {
    const x = (i - 512) / 512
    const excess = Math.abs(x) - 0.58
    return excess <= 0 ? x : Math.sign(x) * (0.58 + 0.36 * Math.tanh(excess / 0.36))
  })
  output.connect(ctx.destination)
  return { noise, waves, output }
}

function engine(ctx, bank, carId, local) {
  const profile = profiles[carId]
  const sources = []
  const pan = ctx.createStereoPanner()
  pan.connect(bank.output)
  function volume(output) {
    const node = ctx.createGain()
    node.gain.value = 0
    node.connect(output)
    return node
  }
  function filter(output, type, hz) {
    const node = ctx.createBiquadFilter()
    node.type = type
    node.frequency.value = hz
    node.connect(output)
    return node
  }
  function start(source, destination) {
    source.connect(destination)
    source.start()
    sources.push(source)
    return source
  }
  function air(destination, type, hz) {
    const level = volume(destination)
    const source = ctx.createBufferSource()
    source.buffer = bank.noise
    source.loop = true
    start(source, filter(level, type, hz))
    return level.gain
  }

  const bus = volume(pan)
  const cut = volume(bus)
  cut.gain.value = 1
  const pipe = filter(cut, 'lowpass', 480)
  const crank = ctx.createOscillator()
  crank.setPeriodicWave(bank.waves[carId])
  start(crank, pipe)
  let wind, intake, whine, transmission
  if (local) {
    wind = air(bus, 'lowpass', 1050)
    intake = air(cut, 'bandpass', profile.intake)
    whine = volume(cut)
    transmission = start(ctx.createOscillator(), whine)
    // Small irregular cycle-to-cycle variation keeps a held RPM alive.
    const flutter = air(crank.detune, 'lowpass', 38)
    flutter.value = 210
  }

  let gear
  function update(car, level, side, doppler) {
    const now = ctx.currentTime
    const glide = (param, value, time = 0.027) => param.setTargetAtTime(value, now, time)
    const rpm = Math.max(500, car.rpm)
    const rev = unit(rpm / 6800)
    const load = unit(car.throttle)
    const speed = unit(Math.abs(car.v) / 55)
    const pitch = (rpm * doppler) / 120
    if (gear === undefined) crank.frequency.setValueAtTime(pitch, now)
    else glide(crank.frequency, pitch, 0.019)
    glide(pipe.frequency, profile.intake * (0.36 + 0.42 * rev + 1.24 * load))
    const power = 0.14 + 0.14 * rev + 0.22 * load
    glide(bus.gain, level * power)
    glide(pan.pan, side)
    if (gear !== undefined && gear !== car.gear) {
      cut.gain.cancelScheduledValues(now)
      glide(cut.gain, car.gear > gear ? 0.18 : 0.58, 0.007)
      cut.gain.setTargetAtTime(1, now + 0.058, 0.024)
    }
    gear = car.gear
    if (local) {
      glide(wind, (0.44 * speed ** 1.7) / power, 0.12)
      glide(intake, 0.09 + 0.65 * load * rev)
      const turbo = carId === 'venue'
      glide(transmission.frequency, turbo ? 650 + 2250 * rev * load : 140 + 970 * speed, turbo ? 0.15 : 0.045)
      glide(whine.gain, turbo ? 0.047 * load * rev : (0.021 * speed) / Math.sqrt(Math.max(1, gear)), 0.07)
    }
  }

  function stop() {
    const now = ctx.currentTime
    bus.gain.cancelScheduledValues(now)
    bus.gain.setTargetAtTime(0, now, 0.008)
    crank.onended = () => pan.disconnect()
    for (const source of sources) source.stop(now + 0.06)
  }
  return { carId, local, update, stop }
}

export function createAudio() {
  let ctx,
    bank,
    active = false,
    disposed = false
  const voices = new Map()
  function start() {
    if (disposed) return
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext
    if (!Context) return
    try {
      ctx ??= new Context()
      if (ctx.state !== 'running') ctx.resume().catch(() => {})
      bank ??= soundBank(ctx)
      active = true
    } catch {
      // Autoplay or unavailable audio hardware must never block driving.
      active = false
    }
  }
  function update(state, you, dt) {
    if (!active) return
    const driver = state.cars.find((car) => car.id === you)
    const heard = new Set()
    if (driver && !driver.dnf)
      for (const car of state.cars) {
        if (car.dnf) continue
        const local = car.id === you
        const ahead = wrap(car.s - driver.s + LENGTH / 2) - LENGTH / 2
        const side = car.d - driver.d
        const distance = Math.hypot(ahead, side)
        if (distance >= 60) continue
        heard.add(car.id)
        let voice = voices.get(car.id)
        if (voice?.carId !== car.carId || voice.local !== local) {
          voice?.stop()
          voice = engine(ctx, bank, car.carId, local)
          voices.set(car.id, voice)
        }
        const closing = ((driver.v - car.v) * ahead) / Math.max(distance, 1)
        const level = local ? 1 : (0.27 * (1 - distance / 60)) / (1 + distance / 9)
        voice.update(car, level, (0.88 * side) / Math.max(distance, 2), 343 / (343 - closing))
      }
    for (const [id, voice] of voices) {
      if (heard.has(id)) continue
      voice.stop()
      voices.delete(id)
    }
  }
  function stop() {
    active = false
    for (const voice of voices.values()) voice.stop()
    voices.clear()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    stop()
    bank?.output.disconnect()
    ctx?.close().catch(() => {})
    ctx = bank = null
  }
  return { start, update, stop, dispose }
}
