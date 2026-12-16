// Fill a temporary database through the real routes, then check in Chrome that
// /admin shows the same totals as the CLIs, that today's bar holds today's
// races, and that nothing is visible without signing in. Screenshots go to
// test-results/admin/ at phone and desktop widths in light and dark.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WebSocket } from 'ws'

const PASSWORD = 'oracle admin password'
const ZONE = process.env.TZ_ID || 'Asia/Kolkata'
const shots = 'test-results/admin'
mkdirSync(shots, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'rgp-admin-browser-'))
const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, ADMIN_PASSWORD: PASSWORD }
delete env.RAILWAY_ENVIRONMENT_ID
const cli = (script, ...args) =>
  execFileSync(process.execPath, [`server/${script}.js`, ...args], { env, encoding: 'utf8' })
const dayKey = (ms) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ms)
const server = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
let browser
try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const addr = '127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  const base = 'http://' + addr

  // Real routes only: browser reports, an online room start, and the CLI baseline.
  const startedDay = dayKey(Date.now())
  const repeat = randomUUID()
  for (const id of [repeat, randomUUID(), repeat]) {
    const r = await fetch(base + '/api/played', {
      method: 'POST',
      headers: { 'X-Player-Id': id, 'Sec-Fetch-Site': 'same-origin' },
    })
    assert.equal(r.status, 204)
  }
  for (const kind of ['solo', 'solo', 'solo', 'solo-finish', 'practice', 'practice']) {
    const r = await fetch(base + '/api/raced', { method: 'POST', headers: { 'X-Race': kind } })
    assert.equal(r.status, 204)
  }
  for (let room = 0; room < 2; room++) {
    const ws = new WebSocket('ws://' + addr + '/race')
    const queue = []
    ws.on('message', (raw) => queue.push(JSON.parse(raw)))
    await once(ws, 'open', { signal: AbortSignal.timeout(2000) })
    const next = async (type) => {
      for (;;) {
        if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(2000) })
        if (queue.shift().type === type) return
      }
    }
    ws.send(JSON.stringify({ type: 'create' }))
    await next('lobby')
    ws.send(JSON.stringify({ type: 'start' }))
    await next('race')
    ws.terminate()
  }
  cli('race-count', '--baseline', '998')
  const recordedDay = dayKey(Date.now())
  assert.equal(recordedDay, startedDay, `local midnight in ${ZONE} passed while recording; run again`)

  // The CLIs are the oracle.
  const players = Number(cli('player-count'))
  const report = cli('race-count')
  const read = (pattern) => pattern.exec(report).slice(1)
  const [races] = read(/^Races: (\d+)$/m).map(Number)
  const [estimate, sinceUtc] = read(/^ {2}(\d+) before (\S+ \S+ UTC) \(estimate/m)
  const [solo, online] = read(/\(counted: (\d+) solo, (\d+) online\)/).map(Number)
  const [finished, soloFinish, onlineFinish] = read(
    /^Finished since then: (\d+) \((\d+) solo, (\d+) online\)$/m,
  ).map(Number)
  const [practice] = read(/^Practice sessions since then: (\d+)$/m).map(Number)
  assert.deepEqual([players, races, solo, online, finished, practice], [2, 998 + 5, 3, 2, 1, 2], report)

  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const options = (viewport, colorScheme, mobile) => ({
    viewport,
    colorScheme,
    timezoneId: ZONE,
    locale: 'en-IN',
    ...(mobile && { deviceScaleFactor: 3, isMobile: true, hasTouch: true }),
  })
  const phone = { width: 390, height: 844 }
  const desktop = { width: 1280, height: 900 }

  // Without a session: the sign-in form and nothing else.
  const guest = await browser.newContext(options(phone, 'light', true))
  const page = await guest.newPage()
  page.setDefaultTimeout(10000)
  const first = await page.goto(base + '/admin')
  assert.equal(first.status(), 401)
  assert.equal(first.headers()['cache-control'], 'no-store')
  assert.equal(first.headers()['x-robots-tag'], 'noindex')
  const loginHtml = await page.content()
  for (const value of [String(races), sinceUtc.slice(0, 16), 'data-panel'])
    assert.ok(!loginHtml.includes(value), `sign-in page shows ${value}`)
  const unauthenticated = await page.evaluate(async () =>
    Promise.all(
      ['/admin/api/panels/totals', '/admin/api/panels/trends', '/admin/static/app.js'].map(async (path) => {
        const r = await fetch(path)
        return [path, r.status, await r.text()]
      }),
    ),
  )
  for (const [path, status, body] of unauthenticated) {
    assert.equal(status, 401, path)
    assert.ok(!body.includes(String(races)), path)
  }
  await page.screenshot({ path: `${shots}/login-phone-light.png` })
  await page.fill('#password', 'not the password')
  await Promise.all([page.waitForURL('**/admin/login'), page.click('button[type=submit]')])
  assert.equal(await page.locator('.error').textContent(), 'Wrong password.')

  // Signing in shows the CLI totals.
  await page.fill('#password', PASSWORD)
  await Promise.all([page.waitForURL('**/admin'), page.click('button[type=submit]')])
  const ready = async (p) => {
    await p.locator('[data-panel="totals"][data-state="ready"]').waitFor()
    await p.locator('[data-panel="trends"][data-state="ready"]').waitFor()
    await p.locator('[data-chart="races"] svg .hit').first().waitFor()
  }
  await ready(page)
  const value = async (stat) =>
    Number(await page.locator(`[data-stat="${stat}"] .value`).getAttribute('data-value'))
  assert.equal(await value('players'), players)
  assert.equal(await value('races'), races)
  assert.equal(await value('finishes'), finished)
  assert.equal(await value('practice'), practice)
  const racesText = await page.locator('[data-stat="races"]').textContent()
  assert.match(racesText, new RegExp(`${estimate} estimated before`))
  assert.match(racesText, new RegExp(`${solo + online} counted since: ${solo} solo, ${online} online`))
  assert.match(
    await page.locator('[data-stat="finishes"]').textContent(),
    new RegExp(`${soloFinish} solo, ${onlineFinish} online`),
  )
  assert.match(await page.locator('[data-panel="totals"] .note').textContent(), new RegExp(sinceUtc))

  // Today's bar holds today's races; the other charts agree.
  const today = async (chart) => {
    const hits = page.locator(`[data-chart="${chart}"] svg .hit`)
    const last = hits.last()
    assert.equal(
      await last.getAttribute('data-day'),
      recordedDay,
      `${chart}: the last bar is today in ${ZONE}`,
    )
    return Number(await last.getAttribute('data-total'))
  }
  assert.equal(await today('races'), solo + online)
  assert.equal(await today('players'), players)
  assert.equal(await today('finishes'), finished)
  assert.equal(await today('practice'), practice)
  assert.equal(await page.locator('[data-chart="races"] svg .hit').count(), 14)
  assert.ok(
    (await page.locator('[data-chart="races"] svg .hit').first().getAttribute('data-total')) === 'untracked',
    'days before tracking are marked, never zero',
  )
  const racesLabel = await page.locator('[data-chart="races"] svg .hit').last().getAttribute('aria-label')
  assert.match(racesLabel, new RegExp(`: ${solo + online} \\(${solo} solo, ${online} multiplayer\\)$`))
  // A tap on a phone keeps the day's tooltip open; a tap elsewhere closes it.
  const tip = page.locator('[data-chart="races"] .tip')
  await page.locator('[data-chart="races"] svg .hit').last().tap()
  await page.waitForTimeout(300)
  assert.ok(await tip.isVisible(), 'a tap shows the day tooltip')
  assert.match(
    await tip.textContent(),
    new RegExp(`Solo\\s*${solo}.*Multiplayer\\s*${online}.*Total\\s*${solo + online}`),
  )
  await page.locator('[data-panel="totals"] h2').tap()
  await page.waitForTimeout(300)
  assert.ok(!(await tip.isVisible()), 'a tap elsewhere hides it')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 0, `phone layout scrolls sideways by ${overflow}px`)
  await page.screenshot({ path: `${shots}/dashboard-phone-light.png`, fullPage: true })

  // The same session at other sizes and in dark mode.
  const state = await guest.storageState()
  for (const [name, viewport, scheme, mobile] of [
    ['phone-dark', phone, 'dark', true],
    ['desktop-light', desktop, 'light', false],
    ['desktop-dark', desktop, 'dark', false],
  ]) {
    const context = await browser.newContext({ ...options(viewport, scheme, mobile), storageState: state })
    const p = await context.newPage()
    p.setDefaultTimeout(10000)
    await p.goto(base + '/admin')
    await ready(p)
    const sideways = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(sideways <= 0, `${name} scrolls sideways by ${sideways}px`)
    if (!mobile) {
      await p.locator('[data-chart="races"] svg .hit').last().focus()
      assert.ok(await p.locator('[data-chart="races"] .tip').isVisible(), 'focus shows the day tooltip')
    }
    await p.screenshot({ path: `${shots}/dashboard-${name}.png`, fullPage: true })
    if (name === 'desktop-light') {
      await p.click('.choice button[data-value="30"]')
      await p.locator('[data-chart="races"] svg .hit').nth(29).waitFor()
      assert.equal(await p.locator('[data-chart="races"] svg .hit').count(), 30)
      await p.screenshot({ path: `${shots}/dashboard-desktop-light-30.png`, fullPage: true })
    }
    await context.close()
  }

  // Signing out ends the session for this cookie everywhere.
  await Promise.all([page.waitForURL('**/admin'), page.click('form[action="/admin/logout"] button')])
  assert.equal(await page.locator('#password').count(), 1)
  assert.equal(await page.evaluate(async () => (await fetch('/admin/api/panels/totals')).status), 401)
  const replay = await browser.newContext({ ...options(phone, 'light', true), storageState: state })
  const again = await (await replay.newPage()).goto(base + '/admin/api/panels/totals')
  assert.equal(again.status(), 401, 'a copy of the signed-out cookie is refused')
  console.log(
    `Admin oracle passed in ${ZONE}: ${players} players, ${races} races (${estimate} estimated + ${solo} solo + ${online} online), today ${solo + online}. Screenshots in ${shots}/`,
  )
} finally {
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
