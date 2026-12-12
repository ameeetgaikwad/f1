// Exercise the built game. Only this test page can drop the connection.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1152, height: 648 } })
  page.setDefaultTimeout(22000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    const Native = WebSocket
    window.taps = []
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args)
        if (new URL(this.url).pathname !== '/race') return
        const tap = { socket: this }
        window.taps.push(tap)
        this.addEventListener('message', (e) => {
          const m = JSON.parse(e.data)
          if (m.type === 'race') tap.car = m.cars[0]
        })
      }
    }
  })
  await page.goto(process.env.URL || 'http://localhost:5173')
  const click = (action) =>
    page
      .locator('[data-a="' + action + '"]')
      .first()
      .click()
  await click('multi')
  await click('create')
  await click('start')
  await page.locator('#speed').waitFor()
  const drop = async () => {
    const { n, car } = await page.evaluate(() => {
      const conn = window.taps.at(-1)
      conn.socket.close(4001)
      return { n: window.taps.length, car: conn.car }
    })
    await page.waitForFunction((n) => window.taps.length > n && !!window.taps.at(-1).car, n)
    await page.getByText('Reconnected · Controls live', { exact: true }).waitFor()
    const recovered = await page.evaluate(() => window.taps.at(-1).car)
    assert.equal(recovered.id, car.id)
    assert.equal(recovered.driver, car.driver)
    assert.equal(recovered.bot, false)
    assert.equal(recovered.penalty, 5)
    assert.equal(recovered.lap, car.lap)
    return recovered
  }
  await page.keyboard.down('w')
  await page.locator('.penalty').waitFor()
  await page.keyboard.up('w')
  const onGrid = await drop()
  assert.equal(onGrid.v, 0)
  await page.locator('#signal b').waitFor()
  await page.keyboard.down('w')
  await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 100)
  await page.waitForFunction(() => window.taps.at(-1).car.wrecked)
  await page.keyboard.up('w')
  // Wait for the wheels to stop. A wreck still slides after the first impact.
  await page.waitForFunction(() => window.taps.at(-1).car.v === 0)
  const before = await page.evaluate(() => window.taps.at(-1).car)
  const after = await drop()
  assert.ok(before.damage.some((x) => x > 0))
  assert.deepEqual(after.damage, before.damage)
  assert.equal(after.s, before.s)
  assert.ok(after.wrecked)
  await page.keyboard.press('r')
  await page.waitForFunction(() => window.taps.at(-1).car.repair > 0)
  await page.keyboard.press('Escape')
  await click('exit')
  await page.locator('[data-a="single"]').waitFor()
  const count = await page.evaluate(() => window.taps.length)
  await page.waitForTimeout(2050)
  assert.equal(await page.evaluate(() => window.taps.length), count)
  assert.deepEqual(errors, [])
  console.log(
    'Grid and crash reconnects kept the same seat, damage, distance and jump penalty. Repair and exit passed.',
  )
} finally {
  await browser.close()
}
