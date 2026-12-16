// The browser side of the leaderboard, with storage and the network faked.
// It must never loop on failures and only ever send a driver's own laps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lapReporter, sessionLaps } from '../../src/net/leaderboard.js'

function storage({ blocked = false } = {}) {
  const map = new Map([['rgp1-name', 'Driver']])
  const guard = () => {
    if (blocked) throw new DOMException('Storage disabled', 'SecurityError')
  }
  globalThis.localStorage = {
    getItem: (key) => (guard(), map.has(key) ? map.get(key) : null),
    setItem: (key, value) => (guard(), map.set(key, String(value))),
    removeItem: (key) => (guard(), map.delete(key)),
  }
  return map
}
function network(reply) {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const call = { url, init, body: init.body && JSON.parse(init.body) }
    calls.push(call)
    const { status, json } = await reply(call, calls.length)
    return { status, json: async () => json }
  }
  return calls
}
const settle = () => new Promise((done) => setTimeout(done, 5))
const accepted = (body) => ({
  status: 200,
  json: {
    board: body.board,
    best: body.ms,
    improved: true,
    rank: 3,
    week: { best: body.ms, improved: true, rank: 1 },
  },
})
const tags = { manual: true, input: 'touch' }

test('only this driver’s valid laps from the session are reported', () => {
  const race = { phase: 'race' }
  assert.deepEqual(sessionLaps(race, { best: 121.5 }), [121.5])
  assert.deepEqual(sessionLaps(race, { best: 0 }), [])
  assert.deepEqual(sessionLaps(race, { best: 120, bot: true }), [], 'a computer substitute')
  assert.deepEqual(sessionLaps(race, { best: 119 }, 119), [], 'set before the driver took the seat')
  assert.deepEqual(sessionLaps(race, { best: 118 }, 119), [118])
  const qualifying = { phase: 'qualifying' }
  assert.deepEqual(sessionLaps(qualifying, { best: 0, finish: 130, last: 118.25 }), [118.25])
  assert.deepEqual(sessionLaps(qualifying, { best: 0, finish: 130, last: 118.25, invalid: true }), [])
  assert.deepEqual(sessionLaps(qualifying, { best: 0, last: 60 }), [], 'still on the lap')
  // After qualifying the grid cars carry the time, not car.best.
  assert.deepEqual(
    sessionLaps({ phase: 'lineup' }, { best: 0, qualifying: { time: 118.25, invalid: false } }),
    [118.25],
  )
  assert.deepEqual(sessionLaps(race, { best: 0, qualifying: { time: 0, invalid: true } }), [])
  assert.deepEqual(sessionLaps(null, { best: 1 }), [])
})

test('a new best is sent once, in whole milliseconds, with a private token', async () => {
  const map = storage()
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  reports.offer('hard', 118.23456, tags)
  // Every frame offers the same lap again while the request is in flight.
  for (let i = 0; i < 50; i++) reports.offer('hard', 118.23456, tags)
  await settle()
  assert.equal(calls.length, 1)
  const [call] = calls
  assert.equal(call.url, '/api/leaderboard/laps')
  assert.deepEqual(call.body, {
    board: 'hard',
    ms: 118235,
    gearbox: 'manual',
    input: 'touch',
    invalid: false,
    nickname: 'Driver',
  })
  assert.match(call.init.headers['X-Leaderboard-Token'], /^[0-9a-f]{32}$/)
  assert.equal(call.init.headers['X-Leaderboard-Token'], map.get('rgp1-leaderboard-token'))
  assert.equal(call.init.credentials, 'omit')
  assert.equal(call.init.referrerPolicy, 'no-referrer')
  assert.equal(reports.outcome('hard').state, 'ranked')
  // Slower or equal laps are never sent. A faster one is.
  reports.offer('hard', 118.5, tags)
  reports.offer('hard', 118.235, tags)
  await settle()
  assert.equal(calls.length, 1)
  reports.offer('hard', 117.9, tags)
  reports.offer('beginner', 125, tags)
  await settle()
  assert.deepEqual(
    calls.slice(1).map((c) => [c.body.board, c.body.ms]),
    [
      ['hard', 117900],
      ['beginner', 125000],
    ],
  )
  // A new tab remembers the best and sends nothing for the same lap.
  const again = lapReporter()
  again.offer('hard', 117.9, tags)
  await settle()
  assert.equal(calls.length, 3)
})

test('a refused name is never resubmitted in a loop or cleared from Garage', async () => {
  const map = storage()
  const calls = network(() => ({ status: 422, json: { error: 'nickname' } }))
  const reports = lapReporter()
  reports.offer('hard', 118, tags)
  await settle()
  assert.equal(calls.length, 1)
  assert.equal(map.get('rgp1-name'), 'Driver')
  assert.equal(reports.outcome('hard').state, 'needs-name')
})

test('a fresh UTC week accepts a slower best, never replaying a pending lap from Sunday', async () => {
  storage()
  let now = Date.UTC(2026, 11, 20, 23, 59, 59, 999)
  const calls = network(({ body }) => (body.board === 'hard' ? accepted(body) : { status: 503 }))
  const reports = lapReporter(undefined, () => now)
  reports.offer('hard', 118, tags)
  reports.offer('beginner', 124, tags)
  await settle()
  reports.offer('hard', 119, tags)
  assert.equal(calls.length, 2)
  now++
  await reports.retry()
  assert.equal(calls.length, 2)
  reports.offer('hard', 119, tags)
  reports.offer('beginner', 125, tags)
  await settle()
  assert.deepEqual(
    calls.map(({ body }) => body.ms),
    [118000, 124000, 119000, 125000],
  )
})

test('a refused lap is never sent again', async () => {
  storage()
  const calls = network(() => ({ status: 422, json: { error: 'too-fast' } }))
  const reports = lapReporter()
  reports.offer('intermediate', 90, tags)
  await settle()
  for (let i = 0; i < 100; i++) reports.offer('intermediate', 90, tags)
  reports.retry()
  await settle()
  assert.equal(calls.length, 1)
  assert.deepEqual(reports.outcome('intermediate'), { state: 'rejected', ms: 90000, error: 'too-fast' })
})

test('an unavailable server never causes a retry loop', async () => {
  storage()
  let up = false
  const calls = network(({ body }) => {
    if (!up) throw new TypeError('Failed to fetch')
    return accepted(body)
  })
  const changes = []
  const reports = lapReporter((board) => changes.push(board))
  reports.offer('beginner', 124.5, tags)
  await settle()
  assert.equal(reports.outcome('beginner').state, 'offline')
  for (let i = 0; i < 100; i++) reports.offer('beginner', 124.5, tags)
  await new Promise((done) => setTimeout(done, 50))
  assert.equal(calls.length, 1, 'no timer or per-frame retries')
  // A 503 is the same. Only an explicit retry sends the waiting lap again.
  up = true
  reports.retry()
  await settle()
  assert.equal(calls.length, 2)
  assert.equal(reports.outcome('beginner').state, 'ranked')
  assert.ok(changes.length <= 4, 'one sending and one result per attempt')
  // The waiting lap survived in storage between the two attempts.
  reports.retry()
  await settle()
  assert.equal(calls.length, 2, 'nothing left to send')
})

test('with storage blocked nothing is sent and no identity is minted', async () => {
  storage({ blocked: true })
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  reports.offer('hard', 118, tags)
  for (let i = 0; i < 20; i++) reports.offer('hard', 118, tags)
  await settle()
  assert.equal(calls.length, 0)
  assert.equal(reports.outcome('hard').state, 'storage')
})

test('an unnamed lap stays local until the shared prompt saves a name, then Garage changes travel with laps', async () => {
  const map = storage()
  map.delete('rgp1-name')
  const calls = network(({ body }) => accepted(body))
  const reports = lapReporter()
  reports.offer('hard', 118, tags)
  assert.equal(reports.outcome('hard').state, 'needs-name')
  assert.equal(calls.length, 0)
  map.set('rgp1-name', 'Alonso')
  await reports.retry()
  assert.equal(reports.outcome('hard').state, 'ranked')
  assert.equal(calls[0].body.nickname, 'Alonso')
  reports.begin()
  assert.equal(reports.outcome('hard'), null)
  map.set('rgp1-name', 'New Name')
  reports.offer('hard', 117, tags)
  await settle()
  assert.equal(calls[1].body.nickname, 'New Name')
  assert.equal(calls.length, 2)
})

test('reading a board never creates a token and fails quietly', async () => {
  const map = storage()
  let status = 503
  const calls = network(() => ({
    status,
    json: status === 200 ? { entries: [], total: 0, nickname: null } : {},
  }))
  const reports = lapReporter()
  assert.equal(await reports.board('hard', 'all'), null)
  assert.equal(map.has('rgp1-leaderboard-token'), false)
  assert.equal(calls[0].init.headers['X-Leaderboard-Token'], undefined)
  status = 200
  assert.deepEqual(await reports.board('hard', 'week'), { entries: [], total: 0, nickname: null })
  globalThis.fetch = async () => {
    throw new TypeError('offline')
  }
  assert.equal(await reports.board('hard', 'all'), null)
})
