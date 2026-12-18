// Feed multiple timing packets to the built game in one browser task.
// The lobby, lap submissions, temporary store and board reads are real.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { LENGTH } from '../../src/circuit/track.js'
import { DT, play, race } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { returningDriver } from '../support/returning-driver.mjs'
import { multiplayerServer } from '../support/multiplayer.mjs'

function snapshots(id, laps) {
  const state = race([entry(id)], laps.length, { difficulty: 'beginner' })
  const car = state.cars[0]
  const packets = []
  function capture() {
    packets.push(JSON.stringify({ type: 'race', host: id, frame: packets.length, ...state }))
  }
  capture()
  // Skip the distance between crossings. Let the real timing step assign
  // validLap, clear invalid and classify the finish.
  Object.assign(car, { lap: 1, start: 'away' })
  for (const { seconds, invalid = false, d = 0 } of laps) {
    state.tick = Math.round((car.split + seconds) / DT)
    Object.assign(car, { s: car.lap * LENGTH - 0.0001, v: 40, d, invalid })
    play(state, {})
    capture()
  }
  assert.ok(state.done)
  return packets
}

test('online timing survives skipped frames and a rematch gives private feedback', async (t) => {
  const { base } = await multiplayerServer(t)
  const browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } })
  // Keep the frame loop and real DOM. These packets need no 3D rendering.
  await page.route('**/assets/scene-*.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'export function makeScene(){return {draw(){}}}' }),
  )
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const posts = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/leaderboard/laps')) posts.push(req.postDataJSON().ms)
  })
  await returningDriver(page, 'Test Driver')
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(url) {
        super(url)
        this.addEventListener('message', ({ data }) => {
          const message = JSON.parse(data)
          if (message.type !== 'lobby') return
          window.seat = message.you
          window.lobby = () => this.send(JSON.stringify({ type: 'settings', laps: 1 }))
          window.replay = (packets) => {
            for (const data of packets) this.dispatchEvent(new MessageEvent('message', { data }))
          }
        })
      }
    }
  })
  const click = (action) => page.locator(`[data-a="${action}"]`).first().click()
  await page.goto(base)
  await click('multi')
  await click('create')
  await page.locator('.room').waitFor()
  const seat = await page.evaluate(() => window.seat)
  const replay = (packets) => page.evaluate((packets) => window.replay(packets), packets)
  const rank = page.locator('.results #board-rank')

  const invalidLap = { seconds: 130, invalid: true }
  const packets = snapshots(seat, [invalidLap, { seconds: 125 }, { seconds: 128 }])
  await replay([...packets, packets.at(-1)])
  await rank.filter({ hasText: /New personal best 2:05\.000/ }).waitFor()
  assert.match(await rank.textContent(), /Last lap 2:08\.000.*Recorded as Test Driver/)
  assert.deepEqual(posts, [125000], 'the faster middle lap was consumed before classification')

  // Request a real lobby broadcast to reset the client for a rematch.
  await page.evaluate(() => window.lobby())
  await page.locator('.room').waitFor()
  await replay(snapshots(seat, [invalidLap]))
  await rank.filter({ hasText: /No valid lap.*track limits.*Recover/ }).waitFor()
  assert.doesNotMatch(await rank.textContent(), /All four tyres/)

  // The server can invalidate a lap and clear the flag in the same packet.
  // Explain the completed lap without marking the new one as invalid.
  await page.evaluate(() => window.lobby())
  await page.locator('.room').waitFor()
  const outside = { seconds: 125, d: -11 }
  const [start, crossing, finish] = snapshots(seat, [outside, outside])
  await replay([start, crossing])
  await page
    .locator('#toast')
    .filter({ hasText: /Lap 1 .* 2:05\.000 .* Off track .* Lap invalid/ })
    .waitFor()
  const warning = page.locator('#lap-warning')
  assert.equal(await warning.textContent(), '')
  await replay([finish])
  await rank.filter({ hasText: /No valid lap.*Beginner.*All four tyres/ }).waitFor()
  assert.match(await rank.textContent(), /2:05\.000/)
  assert.deepEqual(posts, [125000])
  assert.deepEqual(errors, [])

  // A slower rematch is kept separate from the saved time. A failed
  // faster lap must offer an actionable retry and only claim a rank on ack.
  const rematch = async (seconds) => {
    await page.evaluate(() => window.lobby())
    await page.locator('.room').waitFor()
    await replay(snapshots(seat, [{ seconds }]))
  }
  await rematch(127)
  await rank.filter({ hasText: /2:07\.000.*best this week is still 2:05\.000/ }).waitFor()
  assert.deepEqual(posts, [125000])
  await rematch(110)
  await rank.filter({ hasText: /1:50\.000.*can’t be ranked.*below the minimum/ }).waitFor()
  assert.equal(await rank.locator('button').count(), 0)
  await page.route('**/api/leaderboard/laps', (route) => route.abort(), { times: 1 })
  await rematch(124)
  await rank.filter({ hasText: /upload failed.*2:04\.000.*saved on this device/i }).waitFor()
  assert.doesNotMatch(await rank.textContent(), /Recorded as|New personal best/)
  await click('board-retry')
  await rank.filter({ hasText: /Recorded as Test Driver.*New personal best 2:04\.000/ }).waitFor()
  assert.deepEqual(posts, [125000, 110000, 124000, 124000])
  await page.evaluate(() => window.lobby())
  await page.locator('.room').waitFor()
  await replay(snapshots(seat, [outside]))
  await rank.filter({ hasText: /2:05\.000.*All four tyres/ }).waitFor()
  await click('exit')
  await click('leaderboard')
  const notice = page.locator('#board-own')
  await notice.filter({ hasText: /2:05\.000.*off track.*won’t rank/ }).waitFor()
  await page.locator('#board-rows tr.you').filter({ hasText: '2:04.000' }).waitFor()
  await click('lb-intermediate')
  assert.doesNotMatch(await notice.textContent(), /2:05\.000|off track/)
  await click('lb-beginner')
  await click('lb-week')
  await page.locator('#board-rows tr.you').filter({ hasText: '2:04.000' }).waitFor()

  // Drive straight through Turn 1 in solo practice. The warning must work
  // at speed, without the normal instruments or a recovery key press.
  await click('back')
  await click('single')
  await click('difficulty-beginner')
  await click('practice')
  await page.locator('#hud').waitFor()
  assert.equal(await warning.textContent(), '')
  await page.keyboard.press('h')
  await page.locator('#telemetry').waitFor({ state: 'hidden' })
  await page.keyboard.down('w')
  await warning.filter({ hasText: 'Off track · Lap invalid' }).waitFor()
  await page.keyboard.up('w')
  assert.ok(Number(await page.locator('#speed').textContent()) > 11)
  await page.keyboard.press('h')
  await page.locator('#board').waitFor()
  assert.ok(await warning.isVisible())
  await page.keyboard.press('Escape')
  await click('restart')
  await page.locator('#hud:not(.invalid)').waitFor()
  assert.equal(await warning.textContent(), '')
  assert.deepEqual(posts, [125000, 110000, 124000, 124000])
  assert.deepEqual(errors, [])
})
