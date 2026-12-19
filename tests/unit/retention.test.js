import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createAdmin } from '../../server/admin/index.js'
import { openFunnel, openPlayerCounter, retentionSummary } from '../../server/retention.js'
import { openStats } from '../../server/stats.js'

const DAY = 86400000
const start = Date.parse('2026-01-31T18:29:59.999Z')
const digest = (id) => createHash('sha256').update(id).digest()

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-retention-'))
  const file = join(dir, 'players.sqlite')
  const db = new DatabaseSync(file)
  const legacy = randomUUID()
  db.exec('CREATE TABLE players (digest BLOB PRIMARY KEY) WITHOUT ROWID')
  db.prepare('INSERT INTO players VALUES (?)').run(digest(legacy))
  const stats = openStats(file)
  t.after(() => {
    db.close()
    stats.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const cli = () =>
    execFileSync('npm', ['run', '--silent', 'player-count'], {
      env: { ...process.env, PLAYER_DATA_DIR: dir },
      encoding: 'utf8',
    })
  const summary = (day) => retentionSummary(db, stats, start + day * DAY)
  return { db, file, stats, legacy, cli, summary }
}

test('migration preserves production rows and CLI bytes, and never gives old players a cohort', (t) => {
  const { db, stats, legacy, cli, summary } = fixture(t)
  const snapshot = () => db.prepare('SELECT * FROM players').all()
  const before = snapshot()
  assert.equal(cli(), '1\n')
  const record = openPlayerCounter(db, stats, start)
  assert.deepEqual(snapshot(), before)
  assert.equal(cli(), '1\n')
  for (const day of [0, 0, 1, 2, 5]) record(digest(legacy), start + day * DAY)
  const data = summary(5)
  assert.equal(data.since, '2026-01-31')
  assert.deepEqual(data.cohorts, [])
  assert.deepEqual(
    data.days.slice(-6).map((d) => [d.new, d.returning]),
    [
      [0, 1],
      [0, 1],
      [0, 1],
      [0, 0],
      [0, 0],
      [0, 1],
    ],
  )
  assert.equal(data.wau, 1)
  assert.equal(summary(12).wau, 0)
  assert.deepEqual(snapshot(), before)
  assert.equal(cli(), '1\n')
})

test('IST midnight rolls the month, once per day and per return window across restarts', (t) => {
  const { db, stats, summary } = fixture(t)
  const [a, b, c, d, e] = Array.from({ length: 5 }, () => digest(randomUUID()))
  const record = openPlayerCounter(db, stats, start)
  for (const id of [a, b, c, d, a, d]) record(id, start)
  for (const id of [a, a, b, e, e]) record(id, start + 1)
  assert.deepEqual(summary(1).d1, { returned: 0, eligible: 0 })
  const again = openPlayerCounter(db, stats, start + DAY)
  again(a, start + DAY)
  for (const day of [2, 3, 5, 7]) again(a, start + day * DAY)
  again(c, start + 7 * DAY)
  again(d, start + 8 * DAY)
  assert.deepEqual(summary(7).d7, { returned: 0, eligible: 0 })
  const data = summary(8)
  assert.deepEqual(data.d1, { returned: 2, eligible: 5 })
  assert.deepEqual(data.d7, { returned: 2, eligible: 4 })
  assert.deepEqual(data.cohorts, [
    { day: '2026-02-01', new: 1, d1: 0, d7: null },
    { day: '2026-01-31', new: 4, d1: 2, d7: 2 },
  ])
  assert.deepEqual(
    data.days.slice(-9, -7).map((d) => [d.day, d.new, d.returning]),
    [
      ['2026-01-31', 4, 0],
      ['2026-02-01', 1, 2],
    ],
  )
  assert.equal(data.wau, 3)
  assert.deepEqual(summary(9).d7, { returned: 2, eligible: 5 })
})

test('activity excludes earlier races on launch day and practice, and includes online starts and finishes', (t) => {
  const { db, stats, summary } = fixture(t)
  stats.bump('races.solo', 5, start - 1000)
  stats.bump('races.solo-finish', 2, start - 1000)
  openPlayerCounter(db, stats, start)
  for (const kind of ['solo', 'online', 'online-finish', 'practice']) stats.bump('races.' + kind, 1, start)
  stats.bump('visits', 3, start)
  openPlayerCounter(db, stats, start + 1)
  stats.bump('races.solo', 7, start + 1)
  const days = summary(1).days
  assert.deepEqual(
    days.slice(-2).map((d) => [d.visits, d.starts, d.finishes]),
    [
      [3, 2, 1],
      [0, 7, 0],
    ],
  )
  assert.equal(days.at(-3).tracked, false)
  assert.equal(retentionSummary(db, { series: () => null }, start).days.at(-1).visits, null)
})

test('unique players form a nested funnel despite 443 starts, repeats and server restarts', (t) => {
  const { db, stats, summary } = fixture(t)
  const record = openPlayerCounter(db, stats, start)
  const play = openFunnel(db, start)
  const ids = Array.from({ length: 111 }, () => digest(randomUUID()))
  for (const id of ids) play(id, 'visit', start)
  for (const id of ids.slice(0, 41)) {
    record(id, start)
    play(id, 'drive', start)
  }
  for (let i = 0; i < 443; i++) play(ids[i % 30], 'race', start)
  const again = openFunnel(db, start)
  for (let i = 0; i < 33; i++) again(ids[i % 19], 'finish', start)
  for (const step of ['visit', 'drive', 'race', 'finish']) again(ids[0], step, start)
  again(ids[40], 'finish', start) // A practice driver cannot skip the race start.
  again(digest(randomUUID()), 'race', start) // No visit.
  stats.bump('visits', 111, start)
  stats.bump('races.solo', 443, start)
  stats.bump('races.solo-finish', 33, start)
  const day = summary(0).days.at(-1)
  assert.deepEqual(day.funnel, { visitors: 111, drivers: 41, starters: 30, finishers: 19 })
  assert.deepEqual([day.visits, day.starts, day.finishes], [111, 443, 33])
  assert.equal(summary(0).wau, 41)
  assert.equal(retentionSummary(db, { series: () => null }, start).days.at(-1).funnel.starters, 30)
})

test('rollout, quiet days and IST midnight keep earlier activity separate from conversion', (t) => {
  const { db, stats, summary } = fixture(t)
  openPlayerCounter(db, stats, start)
  stats.bump('races.online', 1, start)
  assert.equal(summary(0).days.at(-1).funnel, null)
  const play = openFunnel(db, start + 1)
  const a = digest(randomUUID())
  const b = digest(randomUUID())
  for (const id of [a, b]) {
    play(id, 'visit', start + DAY)
    play(id, 'race', start + DAY)
  }
  play(a, 'finish', start + DAY)
  play(b, 'finish', start + DAY + 1)
  assert.equal(db.prepare('SELECT count(*) AS n FROM funnel_progress').get().n, 0)
  play(a, 'visit', start + DAY + 1)
  const { since, funnelSince, days } = summary(3)
  assert.equal(since, '2026-01-31')
  assert.equal(funnelSince, '2026-02-01')
  assert.equal(days.at(-4).starts, 1)
  assert.deepEqual(
    days.slice(-4).map((d) => d.funnel),
    [
      null,
      { visitors: 2, drivers: 2, starters: 2, finishers: 1 },
      { visitors: 1, drivers: 0, starters: 0, finishers: 0 },
      { visitors: 0, drivers: 0, starters: 0, finishers: 0 },
    ],
  )
})

test('a failed funnel write rolls back both the step and its totals', (t) => {
  const { db, stats, summary } = fixture(t)
  openPlayerCounter(db, stats, start)
  const play = openFunnel(db, start)
  const id = digest(randomUUID())
  play(id, 'visit', start)
  db.exec("CREATE TRIGGER broken BEFORE UPDATE ON funnel_days BEGIN SELECT RAISE(FAIL, 'disk error'); END")
  assert.throws(() => play(id, 'race', start), /disk error/)
  db.exec('DROP TRIGGER broken')
  play(id, 'race', start)
  assert.deepEqual(summary(0).days.at(-1).funnel, { visitors: 1, drivers: 1, starters: 1, finishers: 0 })
})

test('a missing launch baseline stays unknown when race slots become readable after restart', (t) => {
  const { db, stats, summary } = fixture(t)
  stats.bump('races.solo', 5, start - 1000)
  stats.bump('races.solo-finish', 4, start - 1000)
  const record = openPlayerCounter(db, { series: () => null }, start)
  record(digest(randomUUID()), start)
  openPlayerCounter(db, stats, start)
  stats.bump('races.solo', 1, start)
  stats.bump('races.online', 1, start + 1)
  const [launch, next] = summary(1).days.slice(-2)
  assert.equal(launch.new, 1)
  assert.equal(launch.starts, null)
  assert.equal(launch.finishes, null)
  assert.equal(next.starts, 1)
  assert.equal(next.finishes, 0)
})

test('broken retention storage cannot block the original counter or leave a partial update', (t) => {
  const { db, stats, summary, cli } = fixture(t)
  const record = openPlayerCounter(db, stats, start)
  db.exec("CREATE TRIGGER broken BEFORE UPDATE ON retention_days BEGIN SELECT RAISE(FAIL, 'disk error'); END")
  assert.equal(record(digest(randomUUID()), start), 1)
  assert.equal(summary(0).wau, 0)
  db.exec('DROP TABLE retention_days; CREATE TABLE retention_days (x)')
  assert.equal(openPlayerCounter(db, stats, start)(digest(randomUUID()), start), 1)
  assert.equal(cli(), '3\n')
})

test('only authenticated aggregates cross the retention API', async (t) => {
  const { db, file, stats, legacy, summary } = fixture(t)
  const current = randomUUID()
  const record = openPlayerCounter(db, stats, start)
  for (const id of [legacy, current]) record(digest(id), start)
  const visitor = randomUUID()
  const play = openFunnel(db, start)
  play(digest(visitor), 'visit', start)
  play(digest(visitor), 'race', start)
  const password = 'local retention test'
  const admin = createAdmin({ password, file, stats, now: () => start })
  const server = createServer((req, res) => admin(req, res, new URL(req.url, 'http://localhost')))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const api = base + '/admin/api/panels/retention'
  assert.equal((await fetch(api)).status, 401)
  const login = await fetch(base + '/admin/login', {
    method: 'POST',
    body: new URLSearchParams({ password }),
    redirect: 'manual',
  })
  const response = await fetch(api, { headers: { Cookie: login.headers.get('set-cookie').split(';')[0] } })
  assert.equal(response.status, 200)
  const body = await response.text()
  for (const id of [legacy, current, visitor]) {
    for (const secret of [
      id,
      digest(id).toString('hex'),
      digest(id).toString('base64'),
      digest(id).join(','),
    ])
      assert.ok(!body.includes(secret))
  }
  assert.doesNotMatch(body, /digest|user-agent|127\.0\.0\.1|player.id/i)
  const { data } = JSON.parse(body)
  assert.deepEqual(data, summary(0))
  assert.deepEqual(Object.keys(data).sort(), ['cohorts', 'd1', 'd7', 'days', 'funnelSince', 'since', 'wau'])
  assert.deepEqual(data.days.at(-1), {
    day: '2026-01-31',
    tracked: true,
    funnel: { visitors: 1, drivers: 1, starters: 1, finishers: 0 },
    new: 1,
    returning: 1,
    visits: 0,
    starts: 0,
    finishes: 0,
  })
})

function savedProfile(t) {
  const id = randomUUID()
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const items = new Map([['rgp1-player-id', id]])
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => items.get(key), setItem: (key, value) => items.set(key, value) },
  })
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
    else delete globalThis.localStorage
  })
  if (navigator.locks) t.mock.method(navigator.locks, 'request', (_, run) => run())
  return id
}

test('one visit per profile per IST day, and only the human race finish advances the funnel', async (t) => {
  const { trackPlay } = await import('../../src/net/player-count.js')
  const player = savedProfile(t)
  let now = start
  t.mock.method(Date, 'now', () => now)
  const reports = []
  t.mock.method(globalThis, 'fetch', async (path, { headers }) => {
    reports.push([path, headers['X-Visit-Id'], headers['X-Play-Step']])
    return new Response(null, { status: 204 })
  })
  const play = trackPlay()
  play('practice', {})
  play('qualifying', { finish: 95 })
  play('lineup', {})
  play('race', {})
  play('race', { finish: 0, done: true })
  play('race', { finish: 92, resultBot: true, bot: false })
  await new Promise((resolve) => setImmediate(resolve))
  const id = reports[0][1]
  assert.ok(id && id !== player)
  assert.deepEqual(reports, [
    ['/api/visit', id, undefined],
    ['/api/funnel', id, 'drive'],
    ['/api/funnel', id, 'race'],
  ])
  play('race', { finish: 93 })
  play('race', { finish: 93 })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(reports.slice(3), [['/api/funnel', id, 'finish']])
  trackPlay()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(reports.at(-1)[1], id)
  now++
  trackPlay()
  await new Promise((resolve) => setImmediate(resolve))
  assert.notEqual(reports.at(-1)[1], id)
})

test('blocked storage keeps page loads anonymous and skips funnel steps', async (t) => {
  const { trackPlay } = await import('../../src/net/player-count.js')
  savedProfile(t)
  t.mock.method(localStorage, 'getItem', () => {
    throw Error('blocked')
  })
  const reports = []
  t.mock.method(globalThis, 'fetch', async (path, { headers }) => {
    reports.push([path, headers])
    return new Response(null, { status: 204 })
  })
  trackPlay()('race', {})
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(reports, [['/api/visit', {}]])
})

test('a continuous drive crosses IST midnight once and a failed fetch waits for another start', async (t) => {
  const { reportPlayer, checkPlayerDay } = await import('../../src/net/player-count.js')
  let now = start
  t.mock.method(Date, 'now', () => now)
  const id = savedProfile(t)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    requests.push([path, options.headers['X-Player-Id']])
    if (requests.length === 2) throw Error('offline')
    return new Response(null, { status: 204 })
  })
  await reportPlayer()
  await reportPlayer()
  checkPlayerDay()
  assert.equal(requests.length, 1)
  now += 1
  checkPlayerDay()
  await new Promise((resolve) => setImmediate(resolve))
  checkPlayerDay()
  checkPlayerDay()
  assert.equal(requests.length, 2)
  await reportPlayer()
  await reportPlayer()
  assert.deepEqual(requests, Array(3).fill(['/api/played', id]))
})

for (const skew of [60000, -60000]) {
  test(`driving follows the server's IST midnight with ${skew} ms of browser clock skew`, async (t) => {
    const { reportPlayer, checkPlayerDay } = await import(`../../src/net/player-count.js?skew=${skew}`)
    const { db, stats, summary } = fixture(t)
    const midnight = start + 1
    let server = midnight - 120000
    const record = openPlayerCounter(db, stats, server)
    savedProfile(t)
    t.mock.method(Date, 'now', () => server + skew)
    const reports = t.mock.method(globalThis, 'fetch', async (_, { headers }) => {
      record(digest(headers['X-Player-Id']), server)
      return new Response(null, { status: 204, headers: { Date: new Date(server).toUTCString() } })
    })
    await reportPlayer()
    server += 60000
    await reportPlayer()
    assert.equal(reports.mock.callCount(), 1)
    server = midnight
    checkPlayerDay()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(summary(1).days.at(-1).returning, 1)
    server += 60000
    await reportPlayer()
    assert.equal(reports.mock.callCount(), 2)
  })
}
