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
    const original = window.AudioContext
    const hz = 48000
    const renders = {}
    const base = { id: 'one', carId: 'i20', s: -1, d: 0, v: 0, throttle: 0.8, gear: 2, rpm: 3000 }
    let created = 0,
      closed = 0
    async function render(name, change = () => ({})) {
      let time = 0
      const offline = new OfflineAudioContext(2, hz, hz)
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
        const { stop, restart, other = [], ...car } = change(frame)
        if (stop) audio.stop()
        if (restart) audio.start()
        audio.update({ cars: [Object.freeze({ ...base, ...car }), ...other] }, 'one', 1 / 60)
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
        spectrum: [75, 100, 200, 300].map(harmonic),
        shift: measure(0.52, 0.56).level,
        before: measure(0.38, 0.48).level,
        paused: measure(0.55, 0.65).level,
        end: measure(0.9, 1).level,
      }
    }
    for (const carId of ['i20', 'vitara', 'xcent', 'venue']) await render(carId, () => ({ carId }))
    await render('high', () => ({ rpm: 6000 }))
    await render('idle', () => ({ rpm: 820, throttle: 0 }))
    await render('coast', () => ({ throttle: 0 }))
    await render('speed', () => ({ v: 54, throttle: 0 }))
    await render('gear', (frame) => ({ gear: frame < 30 ? 2 : 3 }))
    const rival = { ...base, id: 'two', carId: 'venue', d: 3, s: LENGTH + 1, rpm: 4000 }
    await render('near', () => ({ other: [rival] }))
    await render('far', () => ({ other: [{ ...rival, s: 100 }] }))
    await render('grid', () => ({
      v: 48,
      throttle: 1,
      rpm: 6200,
      other: Array.from({ length: 7 }, (_, i) => ({
        ...base,
        id: 'guest' + i,
        rpm: 6200,
        throttle: 1,
        v: 48,
        d: 3 * (i % 2),
        s: 5 * Math.floor(i / 2) + 1,
      })),
    }))
    await render('restart', (frame) => ({ stop: frame === 20, restart: frame === 42 }))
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
