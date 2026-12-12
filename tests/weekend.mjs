// A first visit with a standard controller. Drive the real UI and compare
// the grid with a reference field. The browser exposes no test controls.
import assert from 'node:assert/strict'
import { clock } from '../src/interface.js'
import { DT, play, race } from '../src/race.js'
import { entry, grid } from '../src/roster.js'
import { SESSION_SECONDS } from '../src/qualifying.js'

function reference() {
  const seats = grid([entry('you')], true)
  seats.splice(3, 0, seats.shift())
  const r = race(seats, 1, { qualifying: true, difficulty: 'beginner' })
  const stop = { steer: 0, brake: 1, gas: 0 }
  for (let t = 0; t < SESSION_SECONDS / DT && r.phase === 'qualifying'; t++) play(r, { you: stop })
  assert.equal(r.phase, 'lineup')
  assert.equal(r.cars[7].id, 'you')
  return r.cars.slice(0, 7).map((c) => {
    assert.ok(c.qualifying.time > 125 && c.qualifying.time < 140)
    return clock(c.qualifying.time)
  })
}

export async function weekend({ page, tap, set, visible, focused, speed }, capture) {
  const expected = reference()
  const tutorial = () => page.evaluate(() => localStorage.getItem('rgp1-tutorial'))
  const selected = (choice) => page.locator(`[data-a="${choice}"][aria-pressed="true"]`).waitFor()
  const noBypass = async () => {
    await tap('options')
    await focused('resume')
    assert.equal(await page.getByRole('button', { name: /skip|restart/i }).count(), 0)
    await tap('circle')
    await page.locator('#overlay:empty').waitFor({ state: 'attached' })
  }
  await tap('down', 'down', 'down')
  await focused('tutorial')
  await capture(page, 'welcome')
  await tap('cross')
  await focused('tutorial-gas')
  await page.getByLabel('5 red lights').waitFor()
  await visible('#lesson-cue', /GO!/)
  for (const [button, step] of [
    ['R2', 'up'],
    ['R1', 'brake'],
    ['L2', 'down'],
    ['L1', 'finish'],
  ]) {
    await tap(button)
    await focused('tutorial-' + step)
    if (step === 'up') await capture(page, 'lesson')
  }
  await tap('cross')
  await focused('single')
  assert.equal(await tutorial(), 'completed')
  await tap('cross')
  await selected('qualifying-off')
  await selected('difficulty-intermediate')
  await tap('down')
  for (const level of ['beginner', 'intermediate', 'hard']) {
    await focused('difficulty-' + level)
    await tap('cross')
    await selected('difficulty-' + level)
    await focused('difficulty-' + level)
    await tap('right')
  }
  await tap('cross', 'down', 'right', 'cross')
  await selected('qualifying-one')
  await capture(page, 'weekend-setup')
  // Replay through Controls and leave with Circle. The chosen weekend
  // survives the menu change and its clock has not yet started.
  await tap('left', 'up', 'up', 'up', 'right')
  await focused('help')
  await tap('cross')
  if (await page.evaluate(() => document.activeElement.id === 'sheet')) await tap('cross')
  await focused('tutorial')
  await tap('cross', 'circle')
  assert.equal(await tutorial(), 'skipped')
  await focused('laps-1')
  await selected('qualifying-one')
  await selected('difficulty-beginner')
  await tap('down', 'down', 'down')
  await focused('go')
  await tap('cross')
  await visible('#board', /Approach/)
  await visible('#gearbox', 'AUTO')
  await noBypass()
  await set({ R2: 1 })
  await visible('#board', /Flying lap/)
  await set({ R2: 0, L2: 1 })
  await speed(0, 0)
  await page
    .locator('#qualifying-result h1')
    .filter({ hasText: /No time/ })
    .waitFor({ timeout: 60000 })
  await set({ L1: 1, R2: 1, L2: 0 })
  await page
    .locator('#qualifying-result h1')
    .filter({ hasText: /P8 · No time/ })
    .waitFor({ timeout: 210000 })
  const times = await page.locator('#qualifying-result .classification > div span').allTextContents()
  assert.deepEqual(times, [...expected, 'No time'])
  console.log('Controller lesson, replay, skip and all three settings. Beginner qualifying order', times)
  await capture(page, 'weekend-grid')
  await noBypass()
  await visible('#signal', /Release L1 and R2/)
  await set({ L1: 0 })
  await visible('#signal', /Release L1 and R2/)
  await page.getByLabel('5 red lights').waitFor()
  await visible('#board', /P8/)
  await speed(0, 0)
  await set({ R2: 0 })
  await visible('#signal', /Press R2/)
  await visible('#signal b', /GO/)
  await set({ R2: 1 })
  await visible('#signal', /Reaction/)
  await speed(45)
  assert.equal(await page.locator('.penalty,#board .highlight strong').count(), 0)
  assert.equal(await page.locator('#dots circle').count(), 8)
  await capture(page, 'weekend-launch')
  await tap('options', 'down', 'down', 'down')
  await focused('exit')
  await tap('cross')
  await focused('single')
  // A new press before lights-out must still be penalized in a quick race.
  await set({ R2: 0 })
  await tap('cross', 'down', 'down', 'cross')
  await selected('qualifying-off')
  await tap('down', 'cross')
  await visible('#board', /P4/)
  await page.getByLabel('1 red lights').waitFor()
  await set({ R2: 1 })
  await visible('.penalty', /Jump start.*\+5 s/)
  await set({ R2: 0 })
  await tap('options', 'down', 'down', 'down', 'cross')
  await focused('single')
  console.log('P8 launch, held clutch and throttle, five lights, motion and deliberate P4 false start passed')
}
