// Exercise the public API against real Web Audio nodes on a controlled clock.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  await page.route('**/__sound', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<button>Drive</button>' }),
  )
  await page.goto((process.env.URL || 'http://localhost:5173') + '/__sound')
  const result = await page.evaluate(async () => {
    const { createAudio } = await import('/src/trackday/audio.js')
    const { LENGTH } = await import('/src/circuit/track.js')
    const { makeCar, engineSpeed } = await import('/src/sim/sim.js')
    const { strike } = await import('/src/sim/damage.js')
    const original = window.AudioContext
    const hz = 48000
    const renders = {}
    const base = {
      ...makeCar(0),
      id: 'one',
      carId: 'i20',
      s: -1,
      d: 0,
      start: 'away',
      v: (42 * 6000) / 12700,
      throttle: 0.8,
      gear: 2,
    }
    let created = 0,
      closed = 0
    async function render(name, change = () => ({})) {
      let time = 0
      let shots = 0
      const offline = new OfflineAudioContext(2, hz, hz)
      const create = offline.createBufferSource.bind(offline)
      offline.createBufferSource = () => {
        const node = create()
        const start = node.start.bind(node)
        node.start = (...args) => {
          if (!node.loop) shots++
          start(...args)
        }
        return node
      }
      window.AudioContext = function () {
        created++
        return new Proxy(offline, {
          get(target, key) {
            if (key === 'currentTime') return time
            if (key === 'state') return 'running'
            if (key === 'close')
              return async () => {
                closed++
              }
            const value = target[key]
            return typeof value === 'function' ? value.bind(target) : value
          },
        })
      }
      const audio = createAudio()
      audio.update({ cars: [base] }, 'one', 1 / 60)
      if (created !== closed) throw Error('Started without gesture')
      audio.start()
      for (let frame = 0; frame < 60; frame++) {
        time = frame / 60
        const { stop, restart, tick = frame, other = [], ...values } = change(frame)
        const car = { ...base, ...values }
        car.rpm = engineSpeed(car)
        if (stop) audio.stop()
        if (restart) audio.start()
        audio.update({ tick, cars: [Object.freeze(car), ...other] }, 'one', 1 / 60)
      }
      const data = await offline.startRendering()
      audio.dispose()
      audio.dispose()
      audio.start()
      const left = data.getChannelData(0),
        right = data.getChannelData(1)
      function measure(a, b) {
        const start = Math.round(a * hz),
          end = Math.round(b * hz)
        let l = 0,
          r = 0,
          delta = 0,
          peak = 0
        for (let i = start; i < end; i++) {
          l += left[i] ** 2
          r += right[i] ** 2
          delta += (right[i] - left[i]) ** 2
          peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
        }
        const rms = (n) => Math.sqrt(n / (end - start))
        return { level: rms(l), right: rms(r), stereo: rms(delta), peak }
      }
      function harmonic(f) {
        let a = 0,
          b = 0
        for (let i = hz / 2; i < hz; i++) {
          const phase = (i * 2 * Math.PI * f) / hz
          a += left[i] * Math.cos(phase)
          b += left[i] * Math.sin(phase)
        }
        return (Math.hypot(a, b) * 4) / hz
      }
      renders[name] = {
        ...measure(0.5, 1),
        spectrum: [150, 200, 400, 600].map(harmonic),
        shots,
        hit: measure(0.5, 0.58),
        tail: measure(0.67, 0.75),
        shift: measure(0.52, 0.56).level,
        before: measure(0.38, 0.48).level,
        paused: measure(0.55, 0.65).level,
        end: measure(0.9, 1).level,
      }
    }
    for (const carId of ['i20', 'vitara', 'xcent', 'venue']) await render(carId, () => ({ carId }))
    await render('high', () => ({ v: (42 * 12000) / 12700 }))
    await render('idle', () => ({ v: 0, gear: 1, throttle: 0 }))
    await render('coast', () => ({ throttle: 0 }))
    await render('speed', () => ({ v: 92, gear: 8, throttle: 0 }))
    await render('gear', (frame) => ({ gear: frame < 30 ? 2 : 3 }))
    const rival = { ...base, id: 'two', carId: 'venue', d: 3, s: LENGTH + 1, rpm: engineSpeed(base) }
    await render('near', () => ({ other: [rival] }))
    await render('far', () => ({ other: [{ ...rival, s: 100 }] }))
    await render('grid', () => ({
      v: 48,
      throttle: 1,
      gear: 3,
      other: Array.from({ length: 7 }, (_, i) => ({
        ...base,
        id: 'guest' + i,
        rpm: engineSpeed({ ...base, v: 48, gear: 3 }),
        throttle: 1,
        v: 48,
        d: 3 * (i % 2),
        s: 5 * Math.floor(i / 2) + 1,
      })),
    }))
    await render('restart', (frame) => ({ stop: frame === 20, restart: frame === 42 }))
    const wreck = { ...base, v: 0, gear: 1, throttle: 0 }
    strike(wreck, 18, 1, 1)
    const crash = (frame) =>
      frame < 30 ? {} : { ...wreck, impact: Math.max(0, 1 - ((frame - 30) * 2.45) / 60) }
    await render('impact', crash)
    const second = { ...wreck }
    strike(second, 18, -1, -1)
    await render('repeat', (i) => (i < 45 ? crash(i) : second))
    await render('muted', (i) => ({ ...crash(i), stop: i === 32, restart: i === 47 }))
    await render('rematch', (i) => (i < 36 ? crash(i) : { tick: i - 36 }))
    const puncture = { ...base, throttle: 0 }
    strike(puncture, 10, -1, 1)
    await render('flat', () => ({ ...puncture, impact: 0 }))
    await render('repair', (i) => (i < 30 ? { ...wreck, impact: 0, repair: 1 } : {}))
    await render('limit', () => ({ v: 96, gear: 8, spin: 1, throttle: 1 }))
    window.AudioContext = original
    return { renders, created, closed }
  })
  const { renders, created, closed } = result
  console.table(
    Object.fromEntries(
      Object.entries(renders).map(([id, { level, peak, stereo, spectrum }]) => [
        id,
        [level, peak, stereo, ...spectrum].map((v) => v.toFixed(4)),
      ]),
    ),
  )
  const { i20, vitara, xcent, venue, high, idle, coast, speed, gear, near, far, restart } = renders
  assert.equal(created, Object.keys(renders).length)
  assert.equal(closed, created)
  for (const sample of Object.values(renders)) assert.ok(sample.level > 0.004 && sample.peak < 1)
  assert.ok(i20.spectrum[1] > 0.06 && high.spectrum[2] > high.spectrum[1] * 3)
  assert.ok(venue.spectrum[0] > venue.spectrum[1] * 2)
  assert.ok(vitara.spectrum[2] / vitara.spectrum[1] > i20.spectrum[2] / i20.spectrum[1] + 0.1)
  assert.ok(xcent.spectrum[3] / xcent.spectrum[1] > i20.spectrum[3] / i20.spectrum[1] + 0.25)
  assert.ok(coast.level < i20.level * 0.8 && idle.level < coast.level)
  assert.ok(speed.level > coast.level * 1.08)
  assert.ok(gear.shift < gear.before * 0.45)
  assert.ok(near.stereo > 0.005 && far.stereo < 1e-6)
  assert.ok(restart.paused === 0 && restart.end > 0.05)
  const { impact, muted, rematch, flat, repair, limit } = renders
  for (const sample of [impact, muted, rematch]) assert.equal(sample.shots, 3)
  assert.equal(renders.repeat.shots, 6)
  assert.ok(impact.hit.right > impact.hit.level * 1.2 && impact.hit.peak > 0.5)
  assert.ok(impact.hit.stereo > 0.04 && impact.end < idle.level * 0.7)
  assert.equal(muted.tail.peak, 0)
  assert.equal(muted.shots, impact.shots)
  assert.ok(rematch.tail.stereo < 1e-6 && rematch.end > 0.05)
  assert.ok(flat.level > flat.right * 1.1 && flat.shots === 0)
  assert.ok(repair.before < idle.level * 0.4 && repair.end > 0.05 && repair.shots === 0)
  assert.ok(limit.level > high.level * 0.8)
  // Check real-time start and resume from a trusted gesture as well.
  await page.evaluate(async () => {
    const { createAudio } = await import('/src/trackday/audio.js')
    const Original = window.AudioContext
    window.AudioContext = class extends Original {
      constructor() {
        super()
        window.ctx = this
      }
    }
    window.audio = createAudio()
    document.querySelector('button').onclick = () => audio.start()
  })
  await page.click('button')
  await page.waitForFunction(() => window.ctx?.state === 'running')
  await page.evaluate(async () => {
    audio.stop()
    await ctx.suspend()
  })
  await page.click('button')
  await page.waitForFunction(() => ctx.state === 'running')
  await page.evaluate(() => audio.dispose())
  await page.waitForFunction(() => ctx.state === 'closed')
} finally {
  await browser.close()
}
