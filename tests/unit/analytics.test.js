import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanEvent, cleanUrl, trackSession } from '../../src/net/analytics.js'

test('URLs keep campaign tags and lose room codes, other queries and fragments', () => {
  const site = 'https://f1.ameeet.dev/'
  assert.equal(cleanUrl(site + '?room=ABCDE'), site)
  assert.equal(cleanUrl(site + '?ROOM=ABCDE&utm_source=reddit#x'), site + '?utm_source=reddit')
  assert.equal(
    cleanUrl('https://www.reddit.com/r/games/?utm_source=a&q=me'),
    'https://www.reddit.com/r/games/',
  )
  assert.equal(cleanUrl('https://%'), null)
  for (const value of ['$direct', 'solo', 3, null, undefined, true]) assert.equal(cleanUrl(value), value)
})

test('every property bag in an event is cleaned without changing the original', () => {
  const url = 'https://f1.ameeet.dev/?room=ABCDE'
  const event = {
    event: '$pageview',
    properties: { $current_url: url, nested: { url }, list: ['a'], laps: 3 },
    $set: { url },
    $set_once: { $initial_current_url: url },
  }
  const copy = structuredClone(event)
  const clean = cleanEvent(event)
  assert.ok(!JSON.stringify(clean).includes('ABCDE'))
  assert.deepEqual(clean.properties.list, ['a'])
  assert.equal(clean.properties.laps, 3)
  assert.deepEqual(event, copy)
  assert.equal(cleanEvent(null), null)
})

test('a grid reports each step once, and only for the driver', () => {
  const sent = []
  const details = { mode: 'solo' }
  const start = () => trackSession(details, (name, props) => sent.push([name, props]))
  const names = () => sent.splice(0).map(([name, props]) => (assert.equal(props, details), name))

  start()('practice', {})
  assert.deepEqual(names(), ['drive_started'])

  const weekend = start()
  for (const phase of ['qualifying', 'lineup', 'race', 'race']) weekend(phase, {})
  assert.deepEqual(names(), ['drive_started', 'race_started'])
  weekend('race', { finish: 90, bot: true })
  weekend('race', { finish: 90, bot: false, resultBot: true })
  assert.deepEqual(names(), [])
  weekend('race', { finish: 90 })
  weekend('race', { finish: 90 })
  assert.deepEqual(names(), ['race_finished'])

  start()('race', {})
  assert.deepEqual(names(), ['drive_started', 'race_started'])
})
