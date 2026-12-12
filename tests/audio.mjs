// Opt-in Web Audio regression checks. Point URL at the local Vite dev server.
// AUDIO_DEMO=1 also exports a stereo WAV from the same mix used for driving.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(new URL('/health', process.env.URL || 'http://localhost:5173').href)
  const result = await page.evaluate(async (demo) => {
    const { createMix } = await import('/src/audio.js')
    const { makeCar, step, engineSpeed } = await import('/src/sim.js')
    const { strike } = await import('/src/damage.js')
    const { transmission } = await import('/src/transmission.js')
    const { LENGTH } = await import('/src/track.js')
    const { lamps } = await import('/src/start.js')
    const rate = 48000

    // Schedule the same controls a 60 Hz game loop would send, then let
    // the real browser renderer process them offline, with no audio device.
    async function render(seconds, frame, sampleRate = rate) {
      const ctx = new OfflineAudioContext(2, Math.round(seconds * sampleRate), sampleRate)
      let time = 0
      const clock = new Proxy(ctx, {
        get(target, key) {
          if (key === 'currentTime') return time
          const v = target[key]
          return typeof v === 'function' ? v.bind(target) : v
        },
      })
      const mix = createMix(clock)
      const car = {
        ...makeCar(0),
        s: 720,
        d: 0,
        v: 47,
        gear: 3,
        throttle: 0.86,
        start: 'away',
        surface: 'asphalt',
      }
      for (let tick = 0; tick < seconds * 60; tick++) {
        time = tick / 60
        const data = frame({ mix, time, tick, car }) || {}
        if (data.stop) mix.stop()
        else mix.update(car, data.cars || [car], { gas: car.throttle, brake: car.brake }, data.tick ?? tick)
      }
      return ctx.startRendering()
    }
    function levels(buf, from = 0.45, to = buf.duration) {
      const l = buf.getChannelData(0),
        r = buf.getChannelData(1)
      const a = Math.round(from * buf.sampleRate),
        b = Math.round(to * buf.sampleRate)
      let peak = 0,
        left = 0,
        right = 0,
        side = 0,
        treble = 0
      for (let i = a; i < b; i++) {
        peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]))
        left += l[i] ** 2
        right += r[i] ** 2
        side += (l[i] - r[i]) ** 2
        treble += (l[i] - (l[i - 1] || 0)) ** 2
      }
      const rms = (x) => Math.sqrt(x / (b - a))
      return {
        peak,
        rms: rms(0.5 * (left + right)),
        side: rms(side),
        pan: 10 * Math.log10((right + 1e-19) / (left + 1e-19)),
        brightness: rms(treble) / (rms(left) || 1),
      }
    }
    function spectrum(buf, hz, from = 0.36, to = buf.duration) {
      const a = buf.getChannelData(0)
      let peak = 0,
        pitch = 0
      for (let k = Math.round(hz) - 20; k <= Math.round(hz) + 20; k++) {
        // Goertzel energy around the expected third crank order.
        const coeff = 2 * Math.cos((2 * Math.PI * k) / buf.sampleRate)
        let z1 = 0,
          z2 = 0
        for (let i = Math.floor(buf.sampleRate * from); i < buf.sampleRate * to; i++) {
          const z0 = a[i] + coeff * z1 - z2
          z2 = z1
          z1 = z0
        }
        const power = z1 * z1 + z2 * z2 - coeff * z1 * z2
        if (power > peak) {
          peak = power
          pitch = k
        }
      }
      const amplitude = (2 * Math.sqrt(peak)) / ((to - from) * buf.sampleRate)
      return { pitch, target: hz, amplitude }
    }
    const stats = {}
    const pitches = []
    for (const [v, gear] of [
      [13, 1],
      [27, 1],
      [37, 2],
      [37, 3],
      [37, 4],
      [47, 3],
      [67, 5],
    ]) {
      let target
      const buf = await render(1.15, ({ car }) => {
        Object.assign(car, { v, gear, manual: true })
        target = engineSpeed(car) / 20
      })
      pitches.push(spectrum(buf, target))
    }
    for (const [name, details] of Object.entries({
      idle: { v: 0, gear: 1, throttle: 0 },
      cockpit: {},
      red: { driver: 0 },
      redSecondSeat: { driver: 1 },
      silver: { driver: 2 },
      cleanAir: { v: 84, gear: 7 },
      draft: { v: 84, gear: 7, draft: 1 },
      pit: { s: 27 },
      stands: { s: LENGTH - 1100 },
      coast: { throttle: 0 },
      brakes: { throttle: 0, brake: 1, skid: 1, lockup: 1, wheelSlip: [-1, 0, 0, 0] },
      wheelspin: { skid: 0.9, spin: 0.95, wheelSlip: [0, 0, 0, 1] },
      gravel: { surface: 'gravel' },
      grass: { surface: 'grass' },
      kerb: { surface: 'kerb', kerb: 1 },
      paint: { surface: 'paint' },
      flat: { flat: true },
      limiter: { limiter: true },
      paused: { stop: true },
      muted: { mute: true },
    })) {
      const b = await render(1, ({ car, mix, time }) => {
        const { flat, mute, stop, ...values } = details
        Object.assign(car, values)
        if (flat) car.damage[4] = 1
        if (mute && time >= 0.18) mix.mute(true)
        return { stop: stop && time >= 0.18 }
      })
      stats[name] = levels(b)
    }
    // Estimate the interaural lag with a rival held alongside.
    // Positive lag means the waveform reaches the left ear first.
    function lag(buf) {
      const left = buf.getChannelData(0),
        right = buf.getChannelData(1)
      let max = -Infinity,
        best = 0
      for (let n = -32; n <= 32; n++) {
        let sum = 0
        for (let i = 24000; i < 47000; i++) sum += left[i] * right[i + n]
        if (sum > max) {
          max = sum
          best = n
        }
      }
      return best
    }
    const delays = {}
    for (const [name, d, offset] of [
      ['left', -2.8, 0],
      ['right', 2.8, 0],
      ['behind', -2.8, -4],
    ]) {
      const b = await render(1, ({ car }) => {
        Object.assign(car, { v: 0, gear: 1, throttle: 0, repair: 1 })
        return { cars: [car, { ...makeCar(1), s: car.s + offset, d, v: 54, gear: 4, throttle: 1 }] }
      })
      stats[name] = levels(b)
      delays[name] = lag(b)
    }
    // Drive past a stationary listener on the main straight. The engine
    // itself holds a constant RPM through the entire pass.
    let source
    const pass = await render(2.4, ({ car, time }) => {
      Object.assign(car, { s: LENGTH - 210, v: 0, gear: 1, throttle: 0, repair: 1 })
      const other = { ...makeCar(1), s: car.s + (time - 1.2) * 56, d: 2.8, v: 56, gear: 4, throttle: 1 }
      source = engineSpeed(other) / 20
      return { cars: [car, other] }
    })
    const passBy = [
      spectrum(pass, (source * 343) / (343 - 56), 0.61, 0.98),
      spectrum(pass, (source * 343) / (343 + 56), 1.42, 1.79),
    ]
    // Hold the road speed fixed. The shift cut and throttle blip should
    // still be audible, along with the changing crank speeds.
    const targets = []
    const shifts = await render(3, ({ car, tick }) => {
      if (!tick) Object.assign(car, { manual: true, v: 40, gear: 2, throttle: 1 })
      if (tick === 86) Object.assign(car, { throttle: 0, brake: 0.72 })
      transmission(car, tick === 42 ? 1 : tick === 120 ? -1 : 0, 1 / 60)
      if ([24, 66, 151].includes(tick)) targets.push(engineSpeed(car) / 20)
    })
    pitches.push(
      spectrum(shifts, targets[0], 0.31, 0.67),
      spectrum(shifts, targets[1], 0.95, 1.35),
      spectrum(shifts, targets[2], 2.38, 2.93),
    )
    stats.driving = levels(shifts, 0.37, 0.68)
    stats.cut = levels(shifts, 0.724, 0.747)
    stats.overrun = levels(shifts, 1.76, 1.97)
    stats.blip = levels(shifts, 2.025, 2.142)
    // Send the fifth light twice, simulating a corrected network clock.
    // No repeat chime should play, even while that last red stays lit.
    const grid = await render(6.5, ({ car, tick }) => {
      Object.assign(car, { v: 0, gear: 1, start: 'grid', throttle: 0 })
      if (tick >= 360) return { tick: tick - 360 }
      const correction = tick >= 296 ? 30 : 0
      return { tick: Math.min(-1, tick - 312 - correction) }
    })
    const chime = (tick, green = false) =>
      spectrum(grid, green ? 1088 : 707, tick / 60 + 0.012, tick / 60 + 0.076).amplitude
    const signals = {
      reds: lamps.slice(0, -1).map((t) => chime(t + 312)),
      correction: chime(306),
      held: chime(336, true),
      go: chime(360, true),
    }
    const impact = await render(
      1.55,
      ({ tick, car }) => {
        if (tick === 36) strike(car, 23, 1, 1)
        car.impact = Math.max(0, car.impact - 0.04)
      },
      44100,
    )
    stats.impact = levels(impact, 0.6, 0.71)
    stats.tail = levels(impact, 1.3, 1.55)
    const stress = await render(3.5, ({ car, tick }) => {
      car.s = 44
      car.throttle = 1
      car.skid = car.kerb = car.lockup = 1
      if (tick % 11 === 0) {
        strike(car, 18, tick % 2 ? 1 : -1, 1)
        car.wrecked = false
      }
      car.impact = Math.max(0, car.impact - 0.05)
      const cars = Array.from({ length: 8 }, (_, i) => ({
        ...car,
        i,
        d: i % 2 ? 2.7 : -2.7,
        s: car.s + 3 * i,
      }))
      return { cars }
    })
    stats.stress = levels(stress, 0)

    const clicks = await render(2, ({ time, mix }) => {
      mix.mute(time > 0.3 && time < 0.72)
      return { stop: time > 1.18 && time < 1.51 }
    })
    stats.unmute = levels(clicks, 0.9, 1.12)
    stats.resume = levels(clicks, 1.74, 1.98)
    let gap = -23
    const rival = { ...makeCar(1), gear: 6, v: 74, throttle: 0.94, d: -2.8, driver: 2 }
    const sweep = await render(15, ({ car, tick, time }) => {
      if (time > 14.74) return { stop: true }
      if (tick === 0) Object.assign(car, makeCar(0), { start: 'clutch', s: -2, d: 0, driver: 0 })
      if (time < 1.8) {
        car.throttle = car.rev = Math.min(0.98, time * 0.77)
      } else {
        car.start = 'away'
        if (tick === 720) strike(car, 11, -1, 1)
        if (tick === 803) strike(car, 25, 1, 1)
        const brake = time > 9.45 && time < 11.8
        // Keep the demonstration on a straight while exercising the actual
        // drivetrain, including automatic upshifts and downshift blips.
        Object.assign(car, { s: 0, d: 0, hdg: 0, slip: 0, yaw: 0 })
        step(car, { gas: brake ? 0 : 1, brake: brake ? 1 : 0, steer: 0 }, 1 / 60)
        car.s = time < 6 ? 0 : 650
        if (time > 11.45 && time < 11.91) car.kerb = 0.92
      }
      // Another car goes by the driver's left ear in the braking zone.
      if (time >= 9.45) {
        gap += (rival.v - car.v) / 60
        rival.s = car.s + gap
        return { tick: tick - 108, cars: [car, rival] }
      }
      return { tick: tick - 108 }
    })
    stats.sweep = levels(sweep, 0)
    let wav = ''
    if (demo) {
      const l = sweep.getChannelData(0),
        r = sweep.getChannelData(1)
      const bytes = new Uint8Array(4 * l.length),
        data = new DataView(bytes.buffer)
      for (let i = 0; i < l.length; i++) {
        data.setInt16(i * 4, Math.round(l[i] * 32767), true)
        data.setInt16(i * 4 + 2, Math.round(r[i] * 32767), true)
      }
      for (let i = 0; i < bytes.length; i += 12000)
        wav += btoa(String.fromCharCode(...bytes.subarray(i, i + 12000)))
    }
    return { stats, pitches, passBy, delays, signals, wav }
  }, process.env.AUDIO_DEMO === '1')
  const { stats: s, pitches, passBy, delays, signals, wav } = result
  console.log('Firing pitch in Hz', pitches.map((p) => p.pitch + ' / ' + p.target.toFixed(1)).join(', '))
  console.log('Pass-by pitch in Hz', passBy.map((p) => p.pitch + ' / ' + p.target.toFixed(1)).join(', '))
  console.table(
    Object.fromEntries(
      Object.entries(s).map(([name, row]) => [
        name,
        Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v.toFixed(4))])),
      ]),
    ),
  )
  if (wav) {
    const pcm = Buffer.from(wav, 'base64'),
      header = Buffer.alloc(44)
    header.write('RIFF', 0)
    header.writeUInt32LE(pcm.length + 36, 4)
    header.write('WAVEfmt ', 8)
    header.writeUInt32LE(16, 16)
    header.writeUInt16LE(1, 20)
    header.writeUInt16LE(2, 22)
    header.writeUInt32LE(48000, 24)
    header.writeUInt32LE(192000, 28)
    header.writeUInt16LE(4, 32)
    header.writeUInt16LE(16, 34)
    header.write('data', 36)
    header.writeUInt32LE(pcm.length, 40)
    fs.mkdirSync('test-results', { recursive: true })
    fs.writeFileSync('test-results/audio-run.wav', Buffer.concat([header, pcm]))
  }
  console.log('Interaural delays in samples', delays)
  console.log('Start tones', signals)
  assert.ok(signals.reds.length === 5 && signals.reds.every((level) => level > 0.035))
  assert.ok(signals.correction < 0.02 && signals.held < 0.02 && signals.go > 0.035)
  for (const row of Object.values(s)) assert.ok(row.peak < 0.96 && Number.isFinite(row.rms))
  for (const p of [...pitches, ...passBy]) assert.ok(Math.abs(p.pitch - p.target) < 11)
  assert.ok(
    Math.abs(s.red.brightness - s.redSecondSeat.brightness) < 0.001 &&
      s.red.brightness > s.silver.brightness * 1.1,
  )
  assert.ok(s.idle.rms > 0.01 && s.cockpit.rms > s.idle.rms * 1.6)
  assert.ok(s.cockpit.brightness < 0.39 && s.cockpit.brightness > s.coast.brightness)
  assert.ok(s.pit.side > s.cockpit.side * 1.35 && s.stands.side > s.cockpit.side * 1.35)
  assert.ok(s.left.pan < -1 && s.right.pan > 1 && s.behind.pan < -1)
  assert.ok(delays.left > 20 && delays.right < -20 && delays.behind > 0)
  assert.ok(s.draft.side < s.cleanAir.side)
  assert.ok(s.cut.rms < s.driving.rms * 0.93 && s.blip.rms > s.overrun.rms * 1.2)
  assert.ok(s.flat.pan > 0 && s.wheelspin.pan > 0 && s.brakes.pan < 0)
  assert.ok(s.impact.rms > s.tail.rms * 1.35)
  assert.ok(s.gravel.brightness > s.grass.brightness && s.kerb.rms > s.paint.rms)
  assert.ok(s.limiter.rms < s.cockpit.rms)
  assert.ok(s.muted.peak < 0.001 && s.paused.peak < 0.001 && s.unmute.rms > 0.04 && s.resume.rms > 0.04)
  console.log('Cockpit audio, shift response, spatial cues, race events, headroom and transport passed.')
} finally {
  await browser.close()
}
