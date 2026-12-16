// One local Chromium page at a time. Vite aliases only the sibling imports
// in this runner. No production code, network service or bundle uses fixtures.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const port = Number(process.env.PORT || 19404)
const base = 'http://127.0.0.1:' + port + '/trackday'
const out = 'test-results/trackday-garage'
mkdirSync(out, { recursive: true })
const vite = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
  plugins: [
    {
      name: 'trackday-ui-fixture',
      enforce: 'pre',
      resolveId(id, importer) {
        if (importer?.endsWith('/src/trackday/main.js') && /^\.\/(race|renderer|link|audio)\.js$/.test(id))
          return resolve('tests/support/trackday-fixture.js')
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url.split('?')[0] === '/trackday') req.url = '/trackday.html'
          next()
        })
      },
    },
  ],
})
let browser
const errors = []
const button = (page, id, value) =>
  page.locator(`[data-do="${id}"]${value ? '[data-value="' + value + '"]' : ''}`)
const capture = async (page, name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: out + '/' + name + '.png' })
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll('.panel,.sheet,button,.tools,.timing,.touch,.model,h1')]
      .filter(
        (el) =>
          el.offsetWidth &&
          (el.scrollWidth > el.clientWidth + 2 || el.getBoundingClientRect().right > innerWidth + 1),
      )
      .map((el) => el.outerHTML.slice(0, 100)),
  )
  assert.deepEqual(overflow, [], name)
  const overlap = await page.evaluate(() => {
    const items = [
      ...document.querySelectorAll('.tools button, .timing, .dash, .touch button, .inspect button'),
    ]
      .filter((el) => el.offsetWidth)
      .map((el) => el.getBoundingClientRect())
    return items.some((a, i) =>
      items
        .slice(i + 1)
        .some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top),
    )
  })
  assert.equal(overlap, false, name)
}
async function open(phone = false, query = '') {
  const page = await browser.newPage({
    isMobile: phone,
    hasTouch: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1400, height: 800 },
  })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('request', (req) => {
    if (/\/api\/|\/src\/main\.js/.test(req.url())) errors.push(req.url())
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text) => (window.copied = text) } })
    navigator.getGamepads = () => (window.pad ? [window.pad] : [])
    localStorage.setItem('rgp1-name', 'Do not change')
  })
  await page.goto(base + query)
  await page.waitForFunction(() => window.probe?.choice)
  return page
}

async function desktop() {
  const page = await open()
  const click = (id, value) => button(page, id, value).click()
  await capture(page, 'garage')
  for (const id of ['vitara', 'xcent', 'i20', 'venue']) {
    await click('pick', id)
    await page.waitForFunction((id) => probe.choice.carId === id, id)
  }
  await page.mouse.move(700, 300)
  await page.mouse.down()
  await page.mouse.move(750, 320)
  await page.mouse.up()
  await click('plus')
  await page.waitForFunction(() => probe.orbit && probe.zoom < 0)
  await page.fill('#name', ' Rapid ')
  await click('create')
  assert.deepEqual(await page.evaluate(() => probe.commands[0]), {
    type: 'create',
    carId: 'venue',
    name: 'Rapid',
  })
  await page.evaluate(() => probe.receive(probe.grid()))
  await capture(page, 'lobby')
  assert.equal(await page.locator('.row bdi b').count(), 0)
  assert.match(await page.locator('.grid').innerText(), /<b>Peer<\/b>/)
  await click('copy')
  await page.waitForFunction((link) => window.copied === link, base + '?room=ABCDE')
  for (const [field, value] of [
    ['laps', 3],
    ['laps', 5],
    ['performance', 'stock'],
    ['laps', 1],
    ['performance', 'equal'],
  ]) {
    await click(field, String(value))
    assert.ok(await button(page, 'start').isDisabled())
    await page.evaluate(
      ([field, value]) => {
        const cmd = probe.commands.at(-1)
        if (cmd.type !== 'settings' || cmd[field] !== value) throw Error('Wrong settings')
        probe.receive({ ...probe.room, [field]: value })
      },
      [field, value],
    )
  }
  await click('edit')
  await click('pick', 'xcent')
  await page.fill('#name', 'New Driver')
  await page.evaluate(() => probe.receive(probe.room))
  await click('save')
  assert.deepEqual(await page.evaluate(() => probe.commands.at(-1)), {
    type: 'choose',
    carId: 'xcent',
    name: 'New Driver',
  })
  await page.evaluate(() => {
    Object.assign(probe.room.players[0], { carId: 'xcent', name: 'New Driver' })
    probe.receive(probe.room)
  })
  await click('start')
  assert.deepEqual(await page.evaluate(() => probe.commands.at(-1)), { type: 'start' })
  await page.evaluate(() => probe.receive({ type: 'error', message: 'Wait for a friend' }))
  assert.equal(await page.innerText('#notice'), 'Wait for a friend')
  await click('start')
  await page.evaluate(() => probe.packet(0))
  await page.waitForFunction(() => document.querySelector('#cue').textContent === '1')
  await page.evaluate(() => probe.packet(3))
  await page.waitForFunction(() => document.querySelector('#cue').textContent === 'GO')
  await page.waitForFunction(() => probe.poses.some((p) => p.state.cars[0].s > 0 && p.state.cars[0].s < 3))
  await page.keyboard.down('w')
  await page.keyboard.down('d')
  for (const key of ['h', 'c', 'r']) await page.keyboard.press(key)
  await page.waitForFunction(
    () =>
      probe.commands.some((c) => c.reset && c.headlights && c.gas) && probe.poses.at(-1).camera === 'chase',
  )
  await page.waitForFunction(() => probe.commands.filter((c) => c.type === 'input').length >= 5)
  assert.ok(
    await page.evaluate(() => {
      const frames = probe.poses.reduce((sum, p) => sum + p.dt, 0)
      const sent = probe.commands.filter((c) => c.type === 'input')
      return Math.abs(frames * 20 - sent.length) <= 1.01 && sent.some((c) => c.steer > 0 && c.gas)
    }),
  )
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  const commands = await page.evaluate(() => probe.commands)
  assert.equal(commands.filter((c) => c.reset).length, 1)
  assert.deepEqual(commands.at(-1), {
    type: 'input',
    steer: 0,
    gas: 0,
    brake: 0,
    reset: false,
    headlights: true,
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.keyboard.up('w')
  await page.keyboard.up('d')
  await page.evaluate(() => probe.packet(120, true))
  await capture(page, 'results')
  assert.match(await page.locator('.sheet').innerText(), /2:10.500/)
  await click('again')
  assert.deepEqual(await page.evaluate(() => probe.commands.at(-1)), { type: 'again' })
  await page.evaluate(() => probe.receive(probe.room))
  await click('leave')
  await page.fill('#code', 'bad!')
  await click('join')
  assert.match(await page.innerText('#notice'), /five-character/)
  await page.fill('#code', 'zx123')
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => probe.commands.at(-1).code), 'ZX123')
  await page.evaluate(() => probe.receive({ type: 'error', message: 'No room' }))
  assert.equal(await page.innerText('#notice'), 'No room')
  await click('join')
  await page.evaluate(() => probe.lost('Offline'))
  assert.equal(await page.innerText('#notice'), 'Offline')
  await click('join')
  await click('leave')
  await page.evaluate(() => probe.receive(probe.grid()))
  assert.equal(await page.locator('.grid').count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-name')), 'Do not change')
  assert.equal(await page.evaluate(() => localStorage.getItem('trackday-name')), 'New Driver')
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  assert.ok(
    await page.evaluate(() => probe.disposed && probe.sounds.at(-1) === 'dispose' && probe.closed === 4),
  )
  await page.close()
  console.log('Host, settings, copy, race, interpolation, neutral input, results, errors and disposal passed')
}

async function phone() {
  const page = await open(true, '?room=ABCDE')
  const tap = (id, value) => button(page, id, value).tap()
  await tap('pick', 'venue')
  await capture(page, 'phone')
  assert.equal(await page.inputValue('#code'), 'ABCDE')
  await tap('join')
  assert.equal(await page.evaluate(() => probe.commands[0].code), 'ABCDE')
  await page.evaluate(() => probe.receive(probe.grid('other', 'me')))
  await capture(page, 'guest')
  assert.equal(await button(page, 'start').count(), 0)
  assert.match(await page.innerText('.row.me'), /You/)
  await page.evaluate(() => probe.packet(75))
  await page.waitForFunction(() => probe.poses.length)
  assert.equal(await page.innerText('#place'), 'P2 / 2')
  await page.evaluate(() => probe.packet(90, true))
  assert.equal(await button(page, 'again').count(), 0)
  await page.evaluate(() => probe.receive(probe.room))
  await tap('leave')
  await page.fill('#name', '?')
  await tap('practice')
  await page.waitForFunction(() => probe.steps.length > 2)
  assert.equal(await page.evaluate(() => probe.poses.at(-1).state.cars[0].name), 'Driver')
  assert.equal(await page.evaluate(() => probe.poses.at(-1).you), 'solo')
  assert.equal(await page.evaluate(() => probe.poses.at(-1).camera), 'cabin')

  const cdp = await page.context().newCDPSession(page)
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const point = async (id, key) => {
    const { x, y, width, height } = await page.locator(`[data-hold=${key}]`).boundingBox()
    return { id, x: x + width / 2, y: y + height / 2 }
  }
  const left = await point(1, 'left'),
    gas = await point(2, 'gas')
  await touch('touchStart', [left])
  await touch('touchStart', [left, gas])
  await page.waitForFunction(() => probe.steps.at(-1).steer < -0.25 && probe.steps.at(-1).gas === 1)
  await capture(page, 'pedals')
  await touch('touchMove', [left, { ...gas, y: gas.y + 35 }])
  await page.waitForFunction(() => probe.steps.at(-1).gas < 0.6 && probe.steps.at(-1).gas > 0.4)
  await touch('touchCancel', [])
  await page.waitForFunction(() => probe.steps.at(-1).steer === 0 && !probe.steps.at(-1).gas)
  assert.ok(
    await page.evaluate(() => {
      const elapsed = probe.poses.filter((p) => p.you === 'solo').reduce((sum, p) => sum + p.dt, 0)
      return Math.abs(elapsed * 60 - probe.steps.length) <= 1.01
    }),
  )
  await tap('camera')
  await tap('lights')
  await tap('reset')
  await tap('sound')
  await page.waitForFunction(
    () => probe.poses.at(-1).camera === 'chase' && probe.steps.some((step) => step.reset && step.headlights),
  )
  assert.equal(await page.evaluate(() => probe.sounds.at(-1)), 'stop')
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForFunction(() => probe.sizes.at(-1)[0] === 844)
  await capture(page, 'landscape-drive')
  await tap('menu')
  await capture(page, 'pause')
  const ticks = await page.evaluate(() => probe.steps.length)
  await tap('leave')
  assert.equal(await page.evaluate(() => probe.steps.length), ticks)
  await capture(page, 'landscape')
  await page.setViewportSize({ width: 320, height: 568 })
  await capture(page, 'small')
  await tap('help')
  await capture(page, 'small-help')
  await tap('back')
  await tap('practice')
  await capture(page, 'small-drive')
  await page.setViewportSize({ width: 568, height: 320 })
  await capture(page, 'compact-drive')
  await page.close()
  console.log(
    'Invite, guest, practice, two native touches, analog pedal, touch cancel, rotation and pause passed',
  )
}

async function gamepad() {
  const page = await open(false, '?room=%20abcde%20&room=OTHER')
  assert.equal(await page.inputValue('#code'), 'ABCDE')
  const frames = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  await page.evaluate(() => {
    window.pad = {
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }
  })
  await frames()
  async function press(n) {
    for (const pressed of [true, false]) {
      await page.evaluate(
        ([n, pressed]) => {
          pad.buttons[n] = { pressed, value: Number(pressed) }
        },
        [n, pressed],
      )
      await frames()
    }
  }
  await press(5)
  assert.equal(await page.evaluate(() => probe.choice.carId), 'vitara')
  await press(13)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'pick')
  for (let i = 0; i < 4; i++) await press(13)
  await press(0)
  await page.locator('dialog').waitFor()
  await press(14)
  await press(14)
  await press(0)
  await press(15)
  await press(15)
  await press(0)
  await press(0)
  await press(14)
  await press(0)
  assert.equal(await page.inputValue('#name'), 'AA')
  await press(13)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'practice')
  await press(0)
  await page.evaluate(() => {
    pad.axes[0] = -0.7
    pad.buttons[7].value = 0.75
  })
  await page.waitForFunction(() => probe.steps.at(-1)?.steer < -0.5 && probe.steps.at(-1).gas === 0.75)
  for (const y of [-0.65, 0, 0.65, 0]) {
    await page.evaluate((value) => (pad.axes[1] = value), y)
    await frames()
    assert.equal(await page.getAttribute('[data-do="lights"]', 'aria-pressed'), 'false')
    assert.match(await page.getAttribute('[data-do="sound"]', 'aria-label'), /sound off/)
  }
  await press(2)
  await press(3)
  await press(12)
  await page.waitForFunction(
    () =>
      probe.steps.some((s) => s.reset) &&
      probe.poses.at(-1).camera === 'chase' &&
      probe.steps.at(-1).headlights,
  )
  await page.evaluate(() => {
    pad.axes[0] = 0
    pad.buttons[7].value = 0
  })
  await press(9)
  await page.locator('.sheet').waitFor()
  await press(13)
  await press(0)
  await page.locator('.panel').waitFor()
  await page.evaluate(() => {
    sessionStorage.fail = '1'
  })
  await page.goto(base + '?room=bad')
  await page.locator('.sheet').waitFor()
  await page.evaluate(() => {
    delete sessionStorage.fail
  })
  await page.getByText('Retry', { exact: true }).click()
  await page.locator('.panel').waitFor()
  assert.match(await page.innerText('#notice'), /Invalid invite/)
  await page.close()
  console.log('Controller navigation, keypad, analog driving, tools, retry and invalid invite passed')
}

try {
  await vite.listen()
  browser = await chromium.launch()
  await desktop()
  await phone()
  await gamepad()
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await vite.close()
}
