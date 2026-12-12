// Run against the unmodified game server. Only the browser's standard
// controller and storage permissions are simulated.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { gearInfo, revLightOn } from '../src/transmission.js'

const base = process.env.URL || 'http://localhost:5173'
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({
      channel: process.env.CHANNEL || 'chrome',
      args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
    })
const errors = []
let raceConnections = 0
const action = (p, a) => p.locator(`button[data-a="${a}"]`).first()
const click = (p, a) => action(p, a).click()
const cue = (p, text) => p.locator('.lesson-cue').filter({ hasText: text }).waitFor()
const status = (p) => p.evaluate(() => localStorage.getItem('rgp1-tutorial'))
const absent = async (p) => assert.equal(await p.locator('[data-a^="tutorial"]').count(), 0)
const preferences = (p) =>
  p.evaluate(() =>
    Object.fromEntries(
      Object.entries(localStorage).filter(([k]) => k.startsWith('rgp1-') && k !== 'rgp1-tutorial'),
    ),
  )

async function open({ mobile = false, code = '', block = [] } = {}) {
  const page = await browser.newPage({
    isMobile: mobile,
    hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 760 },
  })
  page.setDefaultTimeout(35000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('websocket', (ws) => {
    if (new URL(ws.url()).pathname === '/race') raceConnections++
  })
  if (block.length)
    await page.addInitScript((names) => {
      for (const name of names)
        Object.defineProperty(window, name, {
          get() {
            throw new DOMException('Blocked', 'SecurityError')
          },
        })
    }, block)
  await page.goto(base + (code ? '/?room=' + code : ''))
  await page.locator('#sheet').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

async function layout(p, step) {
  const { width, height } = p.viewportSize()
  const issues = await p.evaluate(() => {
    const problems = []
    const sheet = document.querySelector('#sheet')
    const inLesson = document.querySelector('.tutorial')
    const footer = document.querySelector('footer')?.getBoundingClientRect().top ?? innerHeight
    const header = document.querySelector('header').getBoundingClientRect().bottom
    if (inLesson && (sheet.scrollHeight > sheet.clientHeight || sheet.scrollWidth > sheet.clientWidth))
      problems.push('scrolling')
    for (const e of document.querySelectorAll('button[data-a^="tutorial"], #sheet > *')) {
      const b = e.getBoundingClientRect()
      const min = e.closest('header') ? 0 : header
      if (!b.width || b.left < 0 || b.right > innerWidth || b.top < min || b.bottom > footer)
        problems.push(e.outerHTML.slice(0, 100))
      if (
        e.matches('button') &&
        !e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
      )
        problems.push('covered ' + e.dataset.a)
    }
    return problems
  })
  assert.deepEqual(issues, [], step + ' at ' + width + 'x' + height)
  if (process.env.CAPTURE)
    await p.screenshot({ path: `test-results/tutorial/${step}-${width}x${height}.jpg`, quality: 90 })
}

async function dash(p, gear, speed) {
  const rpm = gearInfo(speed, gear).rpm
  assert.deepEqual(
    await p.locator('.lesson-dash b').evaluateAll((nodes) => nodes.map((n) => Number(n.textContent))),
    [gear, Math.round(speed * 3.6), rpm],
  )
  assert.deepEqual(
    await p.locator('.lesson-revs i').evaluateAll((nodes) => nodes.map((n) => n.classList.contains('on'))),
    Array.from({ length: 15 }, (_, i) => revLightOn(rpm, i)),
  )
  assert.equal(await p.locator('#hud, #timer, .penalty').count(), 0)
}

async function keyboard(p) {
  await layout(p, 'home')
  const start = Date.now()
  await click(p, 'tutorial')
  await p.mouse.move(0, 0)
  await layout(p, 'start')
  assert.match(await p.locator('#sheet').innerText(), /L1/)
  await p.keyboard.down('w')
  await cue(p, /still red/i)
  await p.getByLabel('5 red lights').waitFor()
  await cue(p, /^GO!/)
  await p.keyboard.down('w') // repeat after lights-out must not launch
  await cue(p, /^GO!/)
  await p.keyboard.up('w')
  await p.keyboard.press('w')
  await dash(p, 2, 42)
  await layout(p, 'up')
  assert.match(await p.locator('#sheet').innerText(), /Automatic shifts for you/)
  await p.keyboard.press('q')
  await cue(p, /near its limit/)
  await p.keyboard.press('e')
  await dash(p, 3, 42)
  await layout(p, 'brake')
  await p.keyboard.press('q')
  await cue(p, /slow down first/i)
  await p.keyboard.press('s')
  await dash(p, 3, 25)
  await layout(p, 'down')
  await p.keyboard.press('e')
  await cue(p, /slow enough/)
  await p.keyboard.press('q')
  await dash(p, 2, 25)
  await layout(p, 'finish')
  assert.match(await p.locator('.lesson-note b').innerText(), /Automatic/)
  await click(p, 'tutorial-finish')
  const elapsed = Date.now() - start
  assert.ok(elapsed < 60000)
  assert.equal(await status(p), 'completed')
  assert.deepEqual(await preferences(p), {})
  await p.reload()
  await action(p, 'single').waitFor()
  await absent(p)
  console.log(
    'Fresh keyboard lesson, early and wrong inputs, feedback and persistence passed in',
    elapsed,
    'ms',
  )
}

async function controller(p) {
  await p.evaluate(() => localStorage.setItem('rgp1-sepang-best', '95.123'))
  await p.reload()
  await click(p, 'single')
  await click(p, 'laps-3')
  await click(p, 'garage')
  for (const a of ['team-next', 'driver-next', 'setup-next', 'bias-next', 'transmission-manual'])
    await click(p, a)
  const draft = await p.locator('#sheet').innerText()
  const saved = await preferences(p)
  await click(p, 'help')
  await click(p, 'tutorial')
  await p.keyboard.down('Escape')
  await p.keyboard.down('Escape') // holding Back must not cancel the garage draft
  await p.keyboard.up('Escape')
  assert.equal(await p.locator('#sheet').innerText(), draft)
  await p.evaluate(() => {
    const pad = {
      index: 0,
      id: 'Test controller',
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 7, value: Number(i === 7) })),
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  const pad = (pressed, connected = true) =>
    p.evaluate(
      ([pressed, connected]) => {
        const pad = navigator.getGamepads()[0]
        pad.connected = connected
        pad.buttons = pad.buttons.map((_, i) => ({
          pressed: pressed.includes(i),
          value: Number(pressed.includes(i)),
        }))
        return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      },
      [pressed, connected],
    )
  await click(p, 'help')
  await click(p, 'tutorial')
  await cue(p, /^GO!/) // R2 was already held
  await pad([])
  await pad([7])
  await dash(p, 2, 42)
  await pad([], false)
  await pad([5]) // R1 already held on reconnect
  await dash(p, 2, 42)
  await pad([])
  await pad([4, 5]) // contradictory simultaneous press
  await dash(p, 2, 42)
  await pad([])
  await pad([5])
  await dash(p, 3, 42)
  await pad([6])
  await dash(p, 3, 25)
  await pad([4])
  await dash(p, 2, 25)
  await pad([])
  assert.equal(await p.locator('.lesson-note b').innerText(), 'Manual')
  await click(p, 'tutorial-finish')
  assert.equal(await p.locator('#sheet').innerText(), draft)
  assert.deepEqual(await preferences(p), saved)
  await click(p, 'save')
  await p.locator('[data-a="laps-3"].active').waitFor()
  await p.getByText(/1:35\.123/).waitFor()
  await click(p, 'go')
  await p.locator('#signal .lamps').waitFor()
  await absent(p)
  assert.equal(await p.locator('#gearbox').innerText(), 'MAN')
  assert.equal(await p.locator('#speed').innerText(), '0')
  assert.equal(await p.locator('#timer').innerText(), '–:––.–––')
  await p.getByLabel('5 red lights').waitFor()
  await p.locator('#signal b').waitFor()
  await p.keyboard.down('w')
  await p.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 15)
  await p.keyboard.up('w')
  assert.equal(await p.locator('.penalty, #board .highlight strong').count(), 0)
  assert.equal((await preferences(p))['rgp1-sepang-best'], '95.123')
  await click(p, 'pause')
  await click(p, 'exit')
  console.log(
    'Standard R2/R1/L2/L1 edges, garage draft, PB, three laps and a clean manual race launch passed',
  )
}

async function phone() {
  const p = await open({ mobile: true })
  for (const step of ['home', 'gas', 'up', 'brake', 'down', 'finish']) {
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [568, 320],
      [320, 568],
    ]) {
      await p.setViewportSize({ width, height })
      await p.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
      await layout(p, step)
    }
    if (step === 'gas') await cue(p, /^GO!/)
    await action(p, step === 'home' ? 'tutorial' : 'tutorial-' + step).tap()
  }
  assert.equal(await status(p), 'completed')
  await absent(p)
  await p.close()
  console.log('Touch lesson, six layouts at four portrait and landscape phone sizes passed')
}

async function skipping() {
  const p = await open()
  await click(p, 'tutorial-skip')
  await absent(p)
  assert.equal(await status(p), 'skipped')
  await p.reload()
  await action(p, 'single').waitFor()
  await absent(p)
  await click(p, 'multi')
  await p.locator('#code').fill('AB234')
  const path = ['gas', 'up', 'brake', 'down']
  for (let n = 0; n < path.length; n++) {
    await click(p, 'help')
    await click(p, 'tutorial')
    for (const a of path.slice(0, n)) {
      if (a === 'gas') await cue(p, /^GO!/)
      await click(p, 'tutorial-' + a)
    }
    await action(p, 'tutorial-' + path[n]).waitFor()
    await click(p, 'tutorial-skip')
    assert.equal(await p.locator('#code').inputValue(), 'AB234')
    assert.equal(await status(p), 'skipped')
  }
  await click(p, 'back')
  await absent(p)
  await p.close()
  for (const block of [['localStorage'], ['localStorage', 'sessionStorage']]) {
    const p = await open({ block })
    await click(p, 'tutorial')
    await click(p, 'tutorial-skip')
    if (block.length === 1) {
      assert.equal(await p.evaluate(() => sessionStorage.getItem('rgp1-tutorial')), 'skipped')
      await p.reload()
      await action(p, 'single').waitFor()
      await absent(p)
    }
    await click(p, 'single')
    await click(p, 'back')
    await absent(p)
    await p.close()
  }
  console.log('Immediate skip and every step, room-code return, tab storage and no-storage fallback passed')
}

async function online() {
  const host = await open()
  await click(host, 'multi')
  await click(host, 'create')
  const code = await host.locator('.invite b').innerText()
  const guest = await open({ mobile: true, code })
  assert.equal(await guest.locator('#code').inputValue(), code)
  await absent(guest)
  assert.equal(await status(guest), null)
  await click(guest, 'join')
  await host.locator('.roster div:nth-child(2)').waitFor()
  await guest.locator('.roster').waitFor()
  await click(guest, 'help')
  await absent(guest)
  await click(host, 'start')
  for (const p of [host, guest]) {
    await p.locator('#signal .lamps').waitFor()
    await absent(p)
    assert.equal(await p.locator('.penalty').count(), 0)
  }
  assert.equal(await status(guest), null)
  console.log('Fresh host, direct room invitation, lobby Controls and two-player grid passed')
}

try {
  const p = await open()
  await keyboard(p)
  await controller(p)
  await p.close()
  await phone()
  await skipping()
  assert.equal(raceConnections, 0)
  await online()
  assert.equal(raceConnections, 2)
  assert.deepEqual(errors, [])
} catch (error) {
  if (errors.length) console.error('Browser errors', errors)
  throw error
} finally {
  await browser.close()
}
