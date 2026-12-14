// Drive the local or deployed game using its visible cues. No simulation
// state is injected. The same exercise uses physical keys or touch targets.
import { returningDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
try {
  for (const touch of process.env.TOUCH ? [true] : [false, true]) {
    const page = await browser.newPage({
      viewport: touch ? { width: 844, height: 390 } : { width: 1380, height: 788 },
      isMobile: touch,
      hasTouch: touch,
      deviceScaleFactor: touch ? 2 : 1,
    })
    page.setDefaultTimeout(15000)
    const faults = []
    page.on('pageerror', (e) => faults.push(e.message))
    const capture = async (name) => {
      if (process.env.CAPTURE)
        await page.screenshot({
          path: 'test-results/box/' + (touch ? 'phone' : 'desktop') + '-' + name + '.jpg',
          quality: 94,
        })
    }
    await returningDriver(page)
    await page.goto(process.env.URL || 'http://localhost:5173')
    const click = (name) =>
      page
        .locator('[data-a="' + name + '"]')
        .first()
        .click()
    if (touch) {
      await click('garage')
      await click('team-next')
      await click('save')
    }
    await click('single')
    await capture('menu')
    await click('pit-drill')
    const cue = page.locator('#routecue')
    await cue.filter({ hasText: /65 m/ }).waitFor()
    assert.match(await page.locator('#faults').textContent(), /Left front wing lost/)
    await capture('start')
    const cdp = await page.context().newCDPSession(page)
    const points = new Map()
    const keys = { gas: 'w', right: 'd', brake: 's' }
    const press = async (name, down) => {
      if (!touch) return page.keyboard[down ? 'down' : 'up'](keys[name])
      if (down) {
        const r = await page.locator('[data-key="' + name + '"]').boundingBox()
        points.set(name, {
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
          id: Object.keys(keys).indexOf(name) + 1,
        })
      } else points.delete(name)
      await cdp.send('Input.dispatchTouchEvent', {
        type: down ? 'touchStart' : 'touchEnd',
        touchPoints: [...points.values()],
      })
    }
    const distance = (n) =>
      page.waitForFunction((n) => parseInt(document.querySelector('#routecue b')?.innerText) <= n, n)
    await press('gas', true)
    await distance(48)
    await press('right', true)
    // Keys build steering over about 0.3 s here. Touch applies it directly.
    await page.waitForTimeout(touch ? 193 : 330)
    await press('right', false)
    await distance(38)
    await press('gas', false)
    await press('brake', true)
    await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) < 30)
    await press('brake', false)
    await capture('approach')
    // A slower display may sample the brake 2–3 frames later. Feather
    // the gas again if we coast below 17 km/h outside the capture area.
    for (let n = 0; n < 40; n++) {
      const speed = Number(await page.locator('#speed').textContent())
      const label = await cue.textContent()
      if (/Stopping|Hold/.test(label)) break
      if (/Pit out|Merge/.test(label)) throw Error('Overshot stop: ' + label)
      if (speed < 17) {
        await press('gas', true)
        await page.waitForFunction(
          () =>
            Number(document.querySelector('#speed').textContent) > 21 ||
            /Stopping|Hold/.test(document.querySelector('#routecue').textContent),
        )
        await press('gas', false)
      }
      await page.waitForTimeout(120)
    }
    await cue.filter({ hasText: /Stopping|Hold/ }).waitFor()
    await cue.filter({ hasText: /Tyres \+ front wing/ }).waitFor()
    await cue.filter({ hasText: /Hold/ }).waitFor()
    await page.waitForTimeout(730)
    await capture('wheels')
    assert.equal(await page.locator('#speed').textContent(), '0')
    await click('reset')
    await press('gas', true)
    await page.waitForTimeout(3160)
    await capture('wing')
    assert.equal(await page.locator('#speed').textContent(), '0')
    assert.match(await cue.textContent(), /Hold/)
    await press('gas', false)
    await cue.filter({ hasText: /Go/ }).waitFor()
    await capture('go')
    assert.equal(await page.locator('#faults').textContent(), '')
    await press('gas', true)
    await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) >= 79)
    assert.ok(parseInt(await page.locator('#speed').textContent()) <= 80)
    await press('gas', false)
    await click('pause')
    await click('restart')
    await cue.filter({ hasText: /65 m/ }).waitFor()
    assert.match(await page.locator('#faults').textContent(), /Left front wing lost/)
    await click('pause')
    await click('exit')
    await page.locator('[data-a="single"]').waitFor()
    console.log(touch ? 'Touch' : 'Keyboard', 'pit stop, wing service, release, limiter and restart passed')

    // The same accelerator in the Hard drill must carry the driver past the
    // limit and the box without a steering, braking or servicing intervention.
    await click('single')
    await click('difficulty-hard')
    await click('pit-drill')
    await cue.filter({ hasText: /65 m.*80 km\/h/ }).waitFor()
    assert.equal(await page.locator('#gearbox').textContent(), 'MAN')
    await press('gas', true)
    await page
      .locator('#signal .penalty')
      .filter({ hasText: /Pit speeding.*\+5 s/ })
      .waitFor()
    await cue.filter({ hasText: /Box missed/ }).waitFor()
    assert.ok(Number(await page.locator('#speed').textContent()) > 80)
    assert.equal(await page.locator('#gear').textContent(), '1')
    assert.match(await page.locator('#faults').textContent(), /Left front wing lost/)
    assert.doesNotMatch(
      await page.locator('#hud').textContent(),
      /under 30|pit limiter|shift up|rejoin on left/i,
    )
    await press('gas', false)
    await click('pause')
    await click('exit')
    assert.deepEqual(faults, [])
    console.log(touch ? 'Touch' : 'Keyboard', 'Hard drive-through and speeding penalty passed')
    await page.close()
  }
} finally {
  await browser.close()
}
