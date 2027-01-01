import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../../server/leaderboard-store.js'
import { weekStart } from '../../src/net/leaderboard-week.js'

const WEEK = 7 * 86400000
const start = Date.UTC(2026, 11, 14, 9)
const boards = ['beginner', 'intermediate', 'hard']
const owner = (name) => createHash('sha256').update(String(name)).digest()
const lap = (board, ms, nickname = 'Driver') => ({ board, ms, gearbox: 'manual', input: 'touch', nickname })

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-counts-'))
  const file = join(dir, 'players.sqlite')
  const open = []
  t.after(() => {
    for (const each of open) each.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const keep = (each) => (open.push(each), each)
  return {
    store: (options) => keep(openStore(file, options)),
    db: () => keep(new DatabaseSync(file)),
  }
}
// The file as the version before the counts left it.
function older(db) {
  const triggers = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger'").all()
  db.exec(triggers.map(({ name }) => `DROP TRIGGER ${name};`).join('') + 'DROP TABLE leaderboard_counts')
}
const built = (db) =>
  db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE sql LIKE '%leaderboard_counts%'").get().n
function quietly(t) {
  return t.mock.method(console, 'error', () => {}).mock
}

// Every total and place, worked out again from the stored rows.
function check(store, db, now) {
  const entries = db.prepare('SELECT * FROM leaderboard_entries').all()
  const weeks = db.prepare('SELECT * FROM leaderboard_weeks WHERE week = ?').all(weekStart(now))
  const key = (row) => row.board + Buffer.from(row.owner).toString('hex')
  const entry = new Map(entries.map((row) => [key(row), row]))
  for (const period of ['all', 'week'])
    for (const board of boards) {
      const rows = (period === 'all' ? entries : weeks.map((w) => ({ ...entry.get(key(w)), ...w })))
        .filter((row) => row.board === board && !row.hidden)
        .sort((a, b) => a.ms - b.ms || a.at - b.at || (a.id < b.id ? -1 : 1))
      assert.equal(store.board({ board, period }, now).total, rows.length)
      rows.forEach((row, i) =>
        assert.equal(store.board({ board, period, owner: row.owner, limit: 1 }, now).you.rank, i + 1),
      )
    }
}

test('totals and places stay exact through ties, hides, new weeks and pruning', (t) => {
  const files = fixture(t)
  const store = files.store()
  const db = files.db()
  let seed = 7
  const int = (n) => (seed = (seed * 48271) % 2147483647) % n
  let now = start
  for (let i = 0; i < 2000; i++) {
    // A third of the laps land in the same millisecond, on few distinct times.
    if (int(3)) now += int(3600000 * 6)
    const who = owner(int(60))
    const board = boards[int(3)]
    const result = store.submit(who, lap(board, 117000 + int(40) * 50, 'N' + int(9)), now)
    for (const [period, rank] of [
      ['all', result.rank],
      ['week', result.week.rank],
    ])
      assert.equal(store.board({ board, period, owner: who }, now).you?.rank ?? null, rank)
    if (!int(6)) {
      const entries = store.list()
      store[int(2) ? 'hide' : 'unhide'](entries[int(entries.length)].id)
    }
    if (i % 100 === 0) check(store, db, now)
  }
  check(store, db, now)
  assert.ok(now - start > 20 * WEEK, 'weeks were pruned')
  const left = db.prepare('SELECT count(DISTINCT week) AS n FROM leaderboard_counts').get().n
  assert.ok(left <= 11, 'counts of pruned weeks are gone')
})

test('an older file is counted once, and drivers hidden before that come back', (t) => {
  const files = fixture(t)
  const before = files.store()
  for (let i = 0; i < 40; i++)
    for (const week of [0, 1])
      before.submit(owner(i), lap(boards[i % 3], 118000 + (i % 7) * 90 + week, 'D' + i), start + week * WEEK)
  const ids = before.list().map((e) => e.id)
  for (const id of ids.slice(0, 20)) before.hide(id)
  const db = files.db()
  older(db)
  assert.equal(built(db), 0)
  const after = files.store()
  assert.equal(built(db), 7, 'one table and six triggers')
  check(after, db, start + WEEK)
  for (const id of ids.slice(0, 20)) {
    after.unhide(id)
    after.unhide(id)
  }
  check(after, db, start + WEEK)
  assert.equal(after.board({ board: 'hard', period: 'week' }, start + WEEK).total, 13)
  // Opening again changes nothing.
  const counts = db.prepare('SELECT * FROM leaderboard_counts').all()
  files.store()
  assert.deepEqual(db.prepare('SELECT * FROM leaderboard_counts').all(), counts)
})

test('writes by an older server after a rollback are counted', (t) => {
  const files = fixture(t)
  const store = files.store()
  for (let i = 0; i < 30; i++) store.submit(owner(i), lap('hard', 118000 + i * 40), start + i)
  // The older code knows both lap tables and nothing about the counts.
  const db = files.db()
  const now = start + 10 * WEEK
  for (let i = 20; i < 50; i++) {
    db.prepare(
      `INSERT INTO leaderboard_entries (id, board, owner, nickname, ms, gearbox, input, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (board, owner) DO UPDATE SET ms = excluded.ms, at = excluded.at
       WHERE excluded.ms < leaderboard_entries.ms`,
    ).run('older' + i, 'hard', owner(i), 'Old', 118300 + i, 'manual', 'touch', now)
    db.prepare(
      `INSERT INTO leaderboard_weeks VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (board, week, owner) DO UPDATE SET ms = excluded.ms`,
    ).run('hard', weekStart(now), owner(i), 118300 + i, 'manual', 'touch', now)
  }
  db.prepare('DELETE FROM leaderboard_weeks WHERE board = ? AND week < ?').run('hard', weekStart(now))
  const again = files.store()
  for (const at of [start, now]) check(again, db, at)
  again.submit(owner(3), lap('hard', 117000), now)
  check(again, db, now)
})

test('a build that stops halfway leaves the older file as it was and the board right', (t) => {
  const errors = quietly(t)
  const files = fixture(t)
  const before = files.store()
  for (let i = 0; i < 30; i++) before.submit(owner(i), lap('hard', 118000 + (i % 5) * 70), start + i)
  before.hide(before.list()[4].id)
  const db = files.db()
  older(db)
  // The last statement of the build fails, after the table was filled.
  db.exec(`CREATE TRIGGER leaderboard_weeks_removed AFTER DELETE ON leaderboard_weeks BEGIN SELECT 1; END`)
  const store = files.store()
  assert.equal(errors.callCount(), 1)
  assert.equal(built(db), 0)
  check(store, db, start)
  store.submit(owner('new'), lap('hard', 118100), start + 99)
  check(store, db, start)
  db.exec('DROP TRIGGER leaderboard_weeks_removed')
  const next = files.store()
  assert.equal(built(db), 7)
  check(next, db, start)
  // A connection that still counts rows stays right beside one that does not.
  store.submit(owner('last'), lap('hard', 118050), start + 100)
  check(store, db, start)
  check(next, db, start)
})

test('a locked or read-only older file still answers, and takes laps once it is free', (t) => {
  const errors = quietly(t)
  const files = fixture(t)
  const before = files.store()
  for (let i = 0; i < 30; i++) before.submit(owner(i), lap('hard', 118000 + (i % 5) * 70), start + i)
  const db = files.db()
  older(db)
  check(files.store({ readOnly: true }), db, start)
  assert.equal(errors.callCount(), 0)
  db.exec('BEGIN IMMEDIATE')
  const store = files.store()
  assert.equal(errors.callCount(), 1)
  check(store, db, start)
  assert.throws(() => store.submit(owner('new'), lap('hard', 118100), start + 99), /locked/)
  db.exec('ROLLBACK')
  assert.equal(store.submit(owner('new'), lap('hard', 117000), start + 99).rank, 1)
  check(store, db, start)
  files.store()
  assert.equal(built(db), 7)
})

test('the one-time build stays quick on a large board with many hidden drivers', (t) => {
  const files = fixture(t)
  files.store()
  const db = files.db()
  older(db)
  const now = start + 7 * WEEK
  db.exec(`BEGIN;
    WITH RECURSIVE i(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM i WHERE n < 49999)
    INSERT INTO leaderboard_entries
      SELECT printf('%08d', n), 'hard', randomblob(32), 'D', 117000 + n * 7919 % 60000, 'manual', 'touch', ${start}, n % 20 = 0 FROM i;
    WITH RECURSIVE w(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM w WHERE n < 7)
    INSERT INTO leaderboard_weeks
      SELECT board, ${weekStart(start)} + w.n * ${WEEK}, owner, ms, gearbox, input, at FROM leaderboard_entries, w WHERE w.n = 7 OR ms % 8 = w.n;
    COMMIT`)
  const began = performance.now()
  const store = files.store()
  const took = performance.now() - began
  assert.ok(took < 5000, `built in ${Math.round(took)} ms`)
  for (const period of ['all', 'week']) assert.equal(store.board({ board: 'hard', period }, now).total, 47500)
})
