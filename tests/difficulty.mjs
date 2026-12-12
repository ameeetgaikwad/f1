import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.URL || 'http://localhost:5173'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
const errors = []
const button = (page, action) => page.locator(`#sheet button[data-a="${action}"]`).first()
const selected = (page, level) =>
  page.locator(`[data-a="difficulty-${level}"][aria-pressed="true"]`).waitFor()
const shot = (page, name) => page.screenshot({ path: `test-results/difficulty/${name}.jpg`, quality: 90 })
async function open(mobile) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 320, height: 568 } : { width: 1152, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
  })
  page.setDefaultTimeout(30000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base)
  await button(page, 'single').waitFor()
  return page
}

// Read the first AI marker from the rendered map 25 s after lights-out.
// The player stays on the grid, so the HUD shows race time.
async function progress(page) {
  const result = await page.waitForFunction(
    () => {
      const seconds = Number(document.querySelector('#timer')?.textContent.split(':')[1])
      if (!(seconds >= 25)) return
      const dot = document.querySelector('#dots circle')
      const path = document.querySelector('.track-map path')
      const length = path.getTotalLength()
      let nearest = Infinity
      let fraction
      for (let i = 0; i < 250; i++) {
        const p = path.getPointAtLength((length * i) / 1000)
        const distance = Math.hypot(dot.cx.baseVal.value - p.x, dot.cy.baseVal.value - p.y)
        if (distance < nearest) {
          nearest = distance
          fraction = i / 1000
        }
      }
      return { seconds, fraction }
    },
    null,
    { timeout: 120000 },
  )
  return result.jsonValue()
}

try {
  const host = await open(false)
  let previous = 0
  for (const level of ['beginner', 'intermediate', 'hard']) {
    await button(host, 'single').press('Enter')
    if (!previous) await selected(host, 'intermediate')
    const choice = button(host, 'difficulty-' + level)
    await choice.press('Enter')
    await selected(host, level)
    assert.ok(await choice.evaluate((b) => b === document.activeElement))
    assert.match(await host.locator('#ai-detail').innerText(), /AI/)
    await shot(host, level)
    await button(host, 'go').press('Enter')
    await host.locator('.lamps').waitFor()
    await host.locator('#dots circle:nth-child(8)').waitFor({ state: 'attached' })
    const { seconds, fraction } = await progress(host)
    console.log(level, seconds, 's, first AI marker at', fraction * 100, '% of the lap')
    assert.ok(seconds < 26 && fraction > previous + 0.008)
    previous = fraction
    await host.keyboard.press('Escape')
    await host.locator('[data-a="exit"]').click()
  }
  await host.reload()
  await button(host, 'single').click()
  await selected(host, 'hard')
  await host.keyboard.press('Escape')
  await button(host, 'multi').click()
  await button(host, 'create').click()
  await selected(host, 'intermediate')
  const code = await host.locator('.invite b').innerText()

  const guest = await open(true)
  await button(guest, 'single').tap()
  for (const level of ['hard', 'intermediate', 'beginner']) {
    await button(guest, 'difficulty-' + level).tap()
    await selected(guest, level)
  }
  await shot(guest, 'phone')
  await guest.setViewportSize({ width: 667, height: 375 })
  await button(guest, 'difficulty-hard').tap()
  await selected(guest, 'hard')
  await shot(guest, 'landscape')
  await guest.setViewportSize({ width: 390, height: 844 })
  await guest.goto(base + '/?room=' + code)
  await button(guest, 'join').tap()
  await guest.locator('.difficulty').getByText('Intermediate', { exact: true }).waitFor()
  assert.equal(await guest.locator('.difficulty button').count(), 0)
  for (const level of ['hard', 'beginner']) {
    await button(host, 'difficulty-' + level).press('Enter')
    await selected(host, level)
    await guest
      .locator('.difficulty b')
      .filter({ hasText: new RegExp(level, 'i') })
      .waitFor()
    assert.equal(await guest.locator('#ai-detail').innerText(), await host.locator('#ai-detail').innerText())
  }
  await shot(guest, 'guest')
  await button(host, 'fill').click()
  for (const page of [host, guest]) {
    await page.getByText(/No AI opponents/).waitFor()
    assert.equal(await page.locator('.difficulty button').count(), 0)
  }
  await button(host, 'fill').click()
  await selected(host, 'beginner')
  await shot(host, 'room')
  await button(host, 'start').click()
  for (const page of [host, guest]) {
    await page.locator('#dots circle:nth-child(8)').waitFor({ state: 'attached' })
    await page.locator('[data-a="pause"]').click()
    await page.locator('[data-a="exit"]').click()
    await button(page, 'single').click()
    await selected(page, 'hard')
  }
  await guest.evaluate(() => localStorage.setItem('rgp1-difficulty', 'constructor'))
  await guest.reload()
  await button(guest, 'single').tap()
  await selected(guest, 'intermediate')
  assert.deepEqual(errors, [])
  console.log(
    'Keyboard, touch, saved solo choice, locked guest display, AI field and storage fallback passed',
  )
} finally {
  await browser.close()
}
