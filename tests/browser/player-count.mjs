import { returningDriver } from '../support/returning-driver.mjs'
import { browser as userAgent } from '../support/railway-traffic.js'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const dir = mkdtempSync(join(tmpdir(), 'rgp-browser-'))
const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir }
const count = () => Number(execFileSync(process.execPath, ['server/player-count.js'], { env }))
const server = spawn(process.execPath, ['server.js'], { env })
let browser
try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const base = 'http://127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  const solo = await browser.newContext({ userAgent })
  const online = await browser.newContext({ userAgent })
  for (const [context, actions, start, before, after, starters] of [
    [solo, ['single'], 'practice', 0, 1, 0],
    [solo, ['single'], 'go', 1, 1, 1],
    [online, ['multi', 'create'], 'start', 1, 2, 2],
  ]) {
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    await returningDriver(page)
    await page.goto(base)
    const click = (action) =>
      page
        .locator('[data-a="' + action + '"]')
        .first()
        .click()
    for (const action of actions) {
      await click(action)
      // Allow the initial 3D circuit to compile before timing the reports.
      await page.locator('#cover').waitFor({ state: 'detached', timeout: 90000 })
    }
    await page
      .locator('[data-a="' + start + '"]')
      .first()
      .waitFor()
    assert.equal(count(), before)
    const [response, progress] = await Promise.all([
      page.waitForResponse('**/api/played'),
      page.waitForResponse('**/api/funnel'),
      click(start),
    ])
    assert.equal(progress.status(), 204)
    assert.equal(await progress.request().headerValue('x-play-step'), start === 'practice' ? 'drive' : 'race')
    for (const name of ['x-player-id', 'referer', 'cookie'])
      assert.equal(await progress.request().headerValue(name), null)
    const db = new DatabaseSync(join(dir, 'players.sqlite'), { readOnly: true })
    const row = db.prepare('SELECT * FROM funnel_days ORDER BY day DESC LIMIT 1').get()
    db.close()
    assert.deepEqual([row.visitors, row.drivers, row.starters, row.finishers], [after, after, starters, 0])
    assert.equal(response.status(), 204)
    assert.equal(await response.request().headerValue('referer'), null)
    assert.equal(count(), after)
    await page.close()
  }
  console.log('Practice, solo and private race player counts and funnel steps passed')
} finally {
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
