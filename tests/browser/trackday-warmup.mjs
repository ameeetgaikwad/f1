// Run against a local production or development server. Count the shader programs
// linked on each side of Drive, on any GPU or software renderer. SLOW=1 makes the
// browser report every program as unfinished until the page has shown it can wait.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = new URL('/trackday', process.env.URL || 'http://127.0.0.1:5173')
const phone = !!process.env.PHONE
const slow = !!process.env.SLOW
const out = 'test-results/trackday-warmup'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: process.env.MESA
    ? [
        '--ignore-gpu-blocklist',
        '--use-gl=angle',
        '--use-angle=gl',
        '--disable-vulkan',
        '--ozone-platform=x11',
      ]
    : ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({
    viewport: phone ? { width: 422, height: 195 } : { width: 480, height: 270 },
    isMobile: phone,
    hasTouch: phone,
  })
  page.setDefaultTimeout(120000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /GL_INVALID|not prepared/.test(m.text())) errors.push(m.text())
  })
  await page.addInitScript((slow) => {
    const gl = WebGL2RenderingContext.prototype
    const { linkProgram, getExtension, getProgramParameter, shaderSource, attachShader } = gl
    window.links = []
    window.early = 0
    window.held = slow
    const waiting = new WeakMap()
    // Three.js draws its three small reflection filters at once, so they can't wait.
    const small = new WeakSet()
    gl.linkProgram = function (program) {
      links.push(performance.now())
      if (held && !small.has(program)) waiting.set(program, performance.now())
      return linkProgram.call(this, program)
    }
    // The sky is the last thing that the hidden circuit frame prepares.
    gl.shaderSource = function (shader, source) {
      if (source.includes('SHADER_NAME BackgroundCubeMaterial')) window.sky = true
      if (source.includes('SHADER_NAME PMREM')) small.add(shader)
      return shaderSource.call(this, shader, source)
    }
    gl.attachShader = function (program, shader) {
      if (small.has(shader)) small.add(program)
      return attachShader.call(this, program, shader)
    }
    // The car brings its own shaders, which the garage still draws at once.
    let triangles = 0
    for (const name of ['drawElements', 'drawArrays']) {
      const draw = gl[name]
      gl[name] = function (...args) {
        triangles += (name === 'drawElements' ? args[1] : args[2]) / 3
        draw.apply(this, args)
      }
    }
    requestAnimationFrame(function frame() {
      if (triangles > 50000) window.car = true
      triangles = 0
      requestAnimationFrame(frame)
    })
    if (!slow) return
    gl.getExtension = function (name) {
      const known = getExtension.call(this, name)
      return known ?? (name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91b1 } : null)
    }
    // Count the reads that would have frozen the page on the circuit's programs.
    // The page stops waiting for a program after 30 seconds, and then may read it.
    gl.getProgramParameter = function (program, name) {
      if (name === 0x91b1) return !(held && waiting.has(program))
      if (window.pressed && held && performance.now() - waiting.get(program) < 30000) early++
      return getProgramParameter.call(this, program, name)
    }
  }, slow)
  await page.goto(url.href)
  const drive = page.locator('[data-do="practice"]')
  await drive.waitFor()
  const press = () =>
    page.evaluate(() => {
      window.pressed = performance.now()
      document.querySelector('[data-do="practice"]').click()
    })
  const settled = async () => {
    await page.waitForFunction(() => window.sky, null, { polling: 500 })
    await page.waitForTimeout(2000)
  }
  if (slow) {
    await page.waitForFunction(() => window.car)
    await press()
    await page.getByRole('heading', { name: 'Loading circuit…' }).waitFor()
    await page.waitForFunction(() => links.length > 30)
    await page.screenshot({ path: out + '/loading.png' })
    assert.equal(await page.locator('#gear').count(), 0)
    assert.equal(await page.evaluate(() => early), 0)
    // Cancel answers while the driver is still busy.
    await page.locator('[data-do="leave"]').click()
    await drive.waitFor()
    await page.evaluate(() => (held = false))
  }
  await settled()
  await press()
  await page.locator('#gear').waitFor()
  await page.keyboard.press('c')
  await page.waitForTimeout(3000)
  await page.screenshot({ path: out + '/chase.png' })
  const { before, after } = await page.evaluate(() => ({
    before: links.filter((time) => time < pressed).length,
    after: links.filter((time) => time >= pressed).length,
  }))
  console.log({ phone, slow, before, after })
  assert.equal(after, 0)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
