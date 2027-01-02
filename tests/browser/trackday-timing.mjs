// Time the first Track Day drive on a real GPU. URLS takes one or more local servers,
// separated by commas and run in turn. DWELL is the time in the garage after the car
// appears, 0 to press Drive at once. Also accepts RUNS, CPU (throttle) and PHONE=1.
import { chromium } from 'playwright'

const urls = (process.env.URLS || 'http://localhost:5173').split(',')
const { RUNS = 5, DWELL = 5000, CPU = 1, PHONE } = process.env
const view = PHONE
  ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
  : { viewport: { width: 1920, height: 1080 } }

async function drive(url) {
  const browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: [
      '--ignore-gpu-blocklist',
      '--disable-gpu-shader-disk-cache',
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    ],
  })
  try {
    const page = await browser.newPage(view)
    page.setDefaultTimeout(120000)
    page.on('pageerror', (error) => console.log('page error', error.message))
    await page.addInitScript((seed) => {
      const gl = WebGL2RenderingContext.prototype
      const log = (window.timing = { beats: [], links: [], triangles: 0 })
      // Change every shader invisibly, or the driver returns it from its own cache.
      const { shaderSource, linkProgram } = gl
      let count = 0
      gl.shaderSource = function (shader, source) {
        const end = source.lastIndexOf('}')
        const tiny = ((seed + ++count / 1000) * 1e-7).toExponential(9)
        const out = /out\s+(?:highp|mediump)?\s*vec4\s+(\w+)/.exec(source)?.[1]
        const line = source.includes('gl_Position')
          ? `gl_Position.z += ${tiny};`
          : out
            ? `${out}.a += ${tiny};`
            : ''
        shaderSource.call(this, shader, source.slice(0, end) + line + source.slice(end))
      }
      gl.linkProgram = function (program) {
        log.links.push(performance.now())
        linkProgram.call(this, program)
      }
      for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const draw = gl[name]
        gl[name] = function (...args) {
          const [vertices, copies] = name.includes('Elements') ? [args[1], args[4]] : [args[2], args[3]]
          log.triangles += (vertices / 3) * (copies ?? 1)
          if (log.pressed && document.body.classList.contains('track')) log.circuit ??= log.beats.length
          draw.apply(this, args)
        }
      }
      // Each beat is a chance for the page to respond. A frozen page misses them.
      requestAnimationFrame(function beat() {
        log.beats.push(performance.now())
        if (log.triangles > 50000) log.car ??= performance.now()
        log.triangles = 0
        requestAnimationFrame(beat)
      })
    }, Math.random())
    await page.goto(new URL('/trackday', url).href)
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setCPUThrottlingRate', { rate: Number(CPU) })
    await page.waitForFunction(() => timing.car, null, { polling: 20 })
    await page.waitForTimeout(Number(DWELL))
    await page.evaluate(() => {
      timing.pressed = performance.now()
      document.querySelector('[data-do="practice"]').click()
    })
    await page.waitForFunction(() => timing.beats[timing.circuit + 1], null, { polling: 100 })
    await page.waitForTimeout(3000)
    return await page.evaluate(() => {
      const { beats, links, pressed, circuit, car } = timing
      const longest = (times) => Math.round(Math.max(...times.slice(1).map((time, i) => time - times[i])))
      const canvas = document.querySelector('#world').getContext('webgl2')
      const info = canvas.getExtension('WEBGL_debug_renderer_info')
      return {
        car: Math.round(car),
        garageFreeze: longest([car, ...beats.filter((time) => time > car && time < pressed), pressed]),
        freeze: longest([pressed, ...beats.filter((time) => time > pressed)]),
        firstCircuitFrame: Math.round(beats[circuit] - pressed),
        programsBefore: links.filter((time) => time < pressed).length,
        programsAfter: links.filter((time) => time > pressed).length,
        gpu: info && canvas.getParameter(info.UNMASKED_RENDERER_WEBGL),
      }
    })
  } finally {
    await browser.close()
  }
}

const rows = urls.map(() => [])
for (let run = 0; run < Number(RUNS); run++) {
  for (const [i, url] of urls.entries()) {
    const row = await drive(url)
    if (!run && !i) console.log(row.gpu)
    delete row.gpu
    rows[i].push(row)
    console.log(url, JSON.stringify(row))
  }
}
for (const [i, url] of urls.entries()) {
  console.log(url, { DWELL, CPU, PHONE, RUNS })
  for (const key of Object.keys(rows[i][0])) {
    const sorted = rows[i].map((row) => row[key]).sort((a, b) => a - b)
    console.log(' ', key.padEnd(18), 'median', sorted[sorted.length >> 1], 'max', sorted.at(-1))
  }
}
