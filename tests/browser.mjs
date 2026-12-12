import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const base = process.env.URL || 'http://localhost:5173'
const out = 'test-results'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: [
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
})
const problems = []
const click = (p, a) =>
  p
    .locator('[data-a="' + a + '"]')
    .first()
    .click({ timeout: 12000 })
const shot = async (p, k) => {
  await p.waitForTimeout(300)
  await p.screenshot({ path: out + '/' + k + '.jpg', quality: 90 })
}
const create = async (mobile = false, code = '') => {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 860 },
    isMobile: mobile,
    hasTouch: mobile,
  })
  page.setDefaultTimeout(18000)
  page.on('pageerror', (e) => {
    problems.push(e.message)
    console.log(e)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  await page.goto(base + (code ? '/?room=' + code : ''))
  await page.locator('#sheet').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}
try {
  const p = await create()
  await shot(p, 'desktop')
  await click(p, 'garage')
  await click(p, 'team-next')
  await click(p, 'driver-next')
  await click(p, 'setup-next')
  await click(p, 'bias-next')
  await p.getByText('58.0% front').waitFor()
  await shot(p, 'garage')
  await click(p, 'save')
  assert.match(await p.locator('footer').innerText(), /Mercedes/i)
  await click(p, 'single')
  await shot(p, 'single')
  await click(p, 'go')
  await p.locator('#speed').waitFor()
  await shot(p, 'grid')
  await p.keyboard.down('Shift')
  await p.keyboard.down('w')
  await p.locator('.lamps .lit:nth-child(5)').waitFor()
  await shot(p, 'clutch')
  await p.locator('#signal b').waitFor()
  assert.equal(await p.locator('#speed').textContent(), '0')
  await p.keyboard.up('Shift')
  await p.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 22)
  await shot(p, 'launch')
  await p.keyboard.up('w')
  await p.keyboard.down('s')
  await p.waitForFunction(() => document.querySelector('#speed')?.textContent === '0')
  await p.keyboard.up('s')
  await shot(p, 'driver')
  await p.keyboard.press('c')
  await p.locator('#mirror').waitFor()
  await shot(p, 'wide-mirror')
  await p.keyboard.down('z')
  await shot(p, 'glance')
  await p.keyboard.up('z')
  await p.keyboard.press('c')
  await p.locator('#mirror').waitFor({ state: 'hidden' })
  await p.keyboard.press('h')
  await p.locator('#board').waitFor({ state: 'hidden' })
  await p.keyboard.press('h')
  await p.locator('#board').waitFor()
  await p.keyboard.press('Escape')
  await click(p, 'cockpit')
  await click(p, 'eye-next')
  await click(p, 'lens-prev')
  await click(p, 'pillar-next')
  await p.getByText('Solid', { exact: true }).waitFor()
  await p.getByText('High', { exact: true }).waitFor()
  await p.getByText('Narrow', { exact: true }).waitFor()
  await shot(p, 'seat')
  await click(p, 'pillar-next')
  await p.getByText('Hidden', { exact: true }).waitFor()
  await click(p, 'pillar-next')
  await p.getByText('Faded', { exact: true }).waitFor()
  await click(p, 'eye-prev')
  await click(p, 'lens-next')
  await click(p, 'resume')
  await p.keyboard.press('Escape')
  await click(p, 'exit')
  await click(p, 'multi')
  await click(p, 'create')
  const code = await p.locator('.invite b').textContent()
  await shot(p, 'room')
  console.log('Garage and single player passed, room created')
  const m = await create(true, code)
  assert.equal(await m.locator('input').inputValue(), code)
  await click(m, 'join')
  await p.locator('.roster div:nth-child(2)').waitFor()
  await shot(m, 'phone-room')
  await click(p, 'fill')
  await p.getByText('AI field · Off').waitFor()
  await click(p, 'start')
  await Promise.all([p.locator('#speed').waitFor(), m.locator('#speed').waitFor()])
  await shot(m, 'phone-start')
  await m.setViewportSize({ width: 844, height: 390 })
  const gas = await m.locator('[data-key="gas"]').boundingBox()
  const cdp = await m.context().newCDPSession(m)
  await p.keyboard.down('w')
  await p.locator('.penalty').waitFor()
  await shot(p, 'jump-start')
  await Promise.all([p.locator('#signal b').waitFor(), m.locator('#signal b').waitFor()])
  assert.equal(await p.locator('#speed').textContent(), '0')
  await p.keyboard.up('w')
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: gas.x + 20, y: gas.y + 20 }],
  })
  await p.keyboard.down('w')
  for (const page of [m, p])
    await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 12)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await p.keyboard.up('w')
  await shot(m, 'phone-race')
  await p.keyboard.press('Escape')
  await click(p, 'exit')
  await click(m, 'pause')
  await click(m, 'exit')
  await m.setViewportSize({ width: 390, height: 844 })
  await shot(m, 'mobile')
  await click(m, 'garage')
  await shot(m, 'phone-garage')
  await click(m, 'save')
  await click(m, 'single')
  await click(m, 'practice')
  await m.locator('#speed').waitFor()
  await click(m, 'pause')
  await click(m, 'restart')
  await m.locator('#speed').waitFor()
  assert.deepEqual(problems, [])
  console.log('Invite, live multiplayer, touch driving, orientation, practice and restart passed')
} finally {
  await browser.close()
}
