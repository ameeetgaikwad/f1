// Serve the production build as f1.ameeet.dev and intercept PostHog, so the
// real library runs and nothing leaves this machine. Run after a build.
import { returningDriver } from '../support/returning-driver.mjs'
import { browser as userAgent } from '../support/railway-traffic.js'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { gunzipSync } from 'node:zlib'

const SITE = 'https://f1.ameeet.dev'
const env = { ...process.env, PORT: '0' }
delete env.PLAYER_DATA_DIR
const server = spawn(process.execPath, ['server.js'], { env })
let browser

function decode(request) {
  const body = request.postDataBuffer()
  const json = (body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body).toString()
  const data = JSON.parse(json.startsWith('data=') ? atob(decodeURIComponent(json.slice(5))) : json)
  return { json: JSON.stringify(data), events: [data.batch ?? data].flat() }
}

try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const local = 'http://127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    // PostHog skips automated browsers. Look like a visitor, against the stub only.
    args: ['--enable-unsafe-swiftshader', '--disable-blink-features=AutomationControlled'],
  })

  async function visit(path, { origin = SITE, blocked = false, referer } = {}) {
    const context = await browser.newContext({ userAgent })
    const events = []
    const raw = []
    const outside = []
    const errors = []
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === local) return route.continue()
      if (url.origin === SITE) {
        const response = await route.fetch({ url: local + url.pathname + url.search })
        return route.fulfill({ response })
      }
      outside.push(url.href)
      if (blocked || !url.hostname.endsWith('.i.posthog.com')) return route.abort()
      if (request.method() === 'POST') {
        const { json, events: batch } = decode(request)
        raw.push(json)
        events.push(...batch)
      }
      return route.fulfill({ json: { status: 1 }, headers: { 'Access-Control-Allow-Origin': '*' } })
    })
    await context.routeWebSocket(SITE.replace('https', 'wss') + '/race', (client) => {
      const upstream = new WebSocket(local.replace('http', 'ws') + '/race')
      const open = once(upstream, 'open')
      client.onMessage((message) => open.then(() => upstream.send(message)))
      client.onClose(() => upstream.close())
      upstream.onmessage = ({ data }) => client.send(data)
      upstream.onclose = () => client.close()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(30000)
    page.on('pageerror', (error) => errors.push(error.message))
    await returningDriver(page)
    await page.goto(origin + path, { referer })
    const wait = async (name) => {
      for (let i = 0; i < 300; i++) {
        const found = events.filter((e) => e.event === name)
        if (found.length) return found
        await page.waitForTimeout(100)
      }
      throw Error(`No ${name} from ${path}. Saw ${events.map((e) => e.event)}`)
    }
    // A second page in the same browser, as when a visitor comes back.
    const revisit = async (next) => {
      events.length = 0
      await page.goto(origin + next)
      return (await wait('$pageview'))[0]
    }
    return { context, page, events, raw, outside, errors, wait, revisit }
  }

  // A tagged link from Reddit, then a solo race and a restart.
  const solo = await visit('/?utm_source=reddit&utm_campaign=launch&secret=hide-me', {
    referer: 'https://www.reddit.com/r/games/?q=private',
  })
  const [view] = await solo.wait('$pageview')
  const p = view.properties
  assert.equal(p.$current_url, SITE + '/?utm_source=reddit&utm_campaign=launch')
  assert.equal(p.utm_source, 'reddit')
  assert.equal(p.$referring_domain, 'www.reddit.com')
  assert.ok(!p.$cookieless_mode)
  assert.equal(p.$process_person_profile, false)
  assert.equal(p.invited, false)
  const click = (action) => solo.page.locator(`[data-a="${action}"]`).first().click()
  await click('single')
  await solo.page.locator('#cover').waitFor({ state: 'detached', timeout: 90000 })
  await click('go')
  const [started] = await solo.wait('race_started')
  const { mode, difficulty, laps, qualifying, gearbox, input, device } = started.properties
  assert.deepEqual(
    { mode, difficulty, laps, qualifying, gearbox, input, device },
    {
      mode: 'solo',
      difficulty: 'intermediate',
      laps: 1,
      qualifying: 'off',
      gearbox: 'automatic',
      input: 'keyboard',
      device: 'desktop',
    },
  )
  assert.equal(solo.events.filter((e) => e.event === 'drive_started').length, 1)
  const cookies = (await solo.context.cookies()).filter((c) => /^ph_.*_posthog$/.test(c.name))
  assert.deepEqual(
    cookies.map((c) => c.domain),
    ['f1.ameeet.dev'],
    'one cookie, not shared with other ameeet.dev sites',
  )
  const names = new Set(solo.events.map((e) => e.event))
  assert.deepEqual([...names].sort(), ['$pageview', 'drive_started', 'race_started'])
  const again = await solo.revisit('/leaderboard')
  assert.equal(again.properties.distinct_id, p.distinct_id, 'a returning visitor keeps one ID')
  const playerId = await solo.page.evaluate(() => localStorage.getItem('rgp1-player-id'))
  const sent = solo.raw.join()
  for (const value of ['hide-me', 'private', playerId, 'rgp1']) assert.ok(!sent.includes(value), value)
  assert.ok(
    solo.outside.every((url) => new URL(url).pathname.startsWith('/e/') || /\/(batch|i)\//.test(url)),
    solo.outside.join(),
  )
  assert.deepEqual(solo.errors, [])
  await solo.context.close()
  console.log(
    'Referrer, campaign and solo race reported once, with no flags or extra scripts. A return visit keeps the ID.',
  )

  const host = await visit('/')
  await host.page.locator('[data-a="multi"]').first().click()
  await host.page.locator('#cover').waitFor({ state: 'detached', timeout: 90000 })
  await host.page.locator('[data-a="create"]').first().click()
  await host.page.locator('[data-a="start"]').first().click()
  const [online] = await host.wait('race_started')
  assert.equal(online.properties.mode, 'online')
  assert.equal(online.properties.laps, 1)
  assert.equal(online.properties.gearbox, 'automatic')
  assert.ok(!host.raw.join().includes('Apex Pilot'))
  await host.context.close()
  console.log('An online race is reported without the driver name.')

  const guest = await visit('/?room=QWXYZ')
  const [invite] = await guest.wait('$pageview')
  assert.equal(invite.properties.invited, true)
  assert.equal(invite.properties.$current_url, SITE + '/')
  const later = await guest.revisit('/')
  assert.equal(later.properties.invited, false)
  assert.ok(!guest.raw.join().includes('QWXYZ'))
  await guest.context.close()
  console.log('An invite visit is marked and its room code is not sent.')

  const guide = await visit('/how-to-play.html')
  assert.equal((await guide.wait('$pageview'))[0].properties.$pathname, '/how-to-play.html')
  await guide.context.close()

  const board = await visit('/leaderboard')
  assert.equal((await board.wait('$pageview'))[0].properties.$pathname, '/leaderboard')
  await board.context.close()

  const blocked = await visit('/', { blocked: true })
  await blocked.page.locator('[data-a="single"]').first().click()
  await blocked.page.locator('[data-a="go"]').first().click({ timeout: 90000 })
  await blocked.page.locator('#telemetry').waitFor({ timeout: 90000 })
  assert.ok(blocked.outside.length, 'the blocker saw a request')
  assert.deepEqual(blocked.errors, [])
  await blocked.context.close()
  console.log('Guide and leaderboard visits are counted. Play works with PostHog blocked.')

  for (const [path, origin] of [
    ['/', local],
    ['/trackday', SITE],
  ]) {
    const quiet = await visit(path, { origin })
    await quiet.page.waitForTimeout(6000)
    assert.deepEqual(quiet.outside, [], path)
    await quiet.context.close()
  }
  console.log('Local runs and Track Day send nothing.')
} finally {
  await browser?.close()
  server.kill()
}
