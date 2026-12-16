import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openStore } from '../../server/leaderboard-store.js'

const owner = (name) => createHash('sha256').update(name).digest()
const monday = Date.UTC(2026, 11, 14, 9)
const nextMonday = Date.UTC(2026, 11, 21, 0, 0, 0, 1)
const lap = (ms, fields = {}) => ({ board: 'hard', ms, gearbox: 'manual', input: 'keyboard', ...fields })

function fresh(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-board-'))
  const store = openStore(join(dir, 'players.sqlite'))
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return store
}
const names = (view) => view.entries.map((e) => [e.rank, e.nickname, e.ms])

test('a slower lap never replaces a faster one', (t) => {
  const store = fresh(t)
  const me = owner('me')
  store.rename(me, 'Fast One', monday)
  const first = store.submit(me, lap(112000), monday)
  assert.equal(first.improved, true)
  assert.equal(first.best, 112000)
  assert.equal(first.rank, 1)
  assert.equal(first.named, true)
  const slower = store.submit(me, lap(113500, { gearbox: 'automatic' }), monday + 1000)
  assert.equal(slower.improved, false)
  assert.equal(slower.best, 112000)
  assert.equal(slower.week.improved, false)
  const view = store.board({ board: 'hard', period: 'all' }, monday + 2000)
  assert.deepEqual(names(view), [[1, 'Fast One', 112000]])
  assert.equal(view.entries[0].gearbox, 'manual', 'tags stay with the faster lap')
  const faster = store.submit(me, lap(111999, { input: 'touch' }), monday + 3000)
  assert.equal(faster.improved, true)
  const after = store.board({ board: 'hard', period: 'all' }, monday + 4000)
  assert.deepEqual(names(after), [[1, 'Fast One', 111999]])
  assert.equal(after.entries[0].input, 'touch')
  assert.equal(after.total, 1)
})

test('one browser cannot overwrite another browser’s entry', (t) => {
  const store = fresh(t)
  const a = owner('a'),
    b = owner('b')
  store.rename(a, 'Alpha', monday)
  store.rename(b, 'Bravo', monday)
  store.submit(a, lap(115000), monday)
  store.submit(b, lap(119000), monday)
  // Bravo's slower and faster laps only ever change Bravo's row.
  store.submit(b, lap(120000), monday + 1)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, monday)), [
    [1, 'Alpha', 115000],
    [2, 'Bravo', 119000],
  ])
  const better = store.submit(b, lap(114000), monday + 2)
  assert.equal(better.rank, 1)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, monday)), [
    [1, 'Bravo', 114000],
    [2, 'Alpha', 115000],
  ])
  // A rename is per browser too.
  store.rename(b, 'Charlie', monday + 3)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, monday)), [
    [1, 'Charlie', 114000],
    [2, 'Alpha', 115000],
  ])
  assert.equal(store.nickname(a), 'Alpha')
  // Boards are separate entries for the same browser.
  store.submit(a, lap(125000, { board: 'beginner' }), monday + 4)
  assert.deepEqual(names(store.board({ board: 'beginner', period: 'all' }, monday)), [[1, 'Alpha', 125000]])
  assert.equal(store.board({ board: 'intermediate', period: 'all' }, monday).total, 0)
})

test('this week and all time rank correctly across a week boundary', (t) => {
  const store = fresh(t)
  const [a, b, c] = ['a', 'b', 'c'].map(owner)
  store.rename(a, 'Alpha', monday)
  store.rename(b, 'Bravo', monday)
  store.rename(c, 'Charlie', monday)
  const sunday = Date.UTC(2026, 11, 20, 23, 59, 59, 999)
  store.submit(a, lap(110000), monday)
  store.submit(b, lap(111000), sunday)
  // Same week: Alpha leads both views.
  const week1 = store.board({ board: 'hard', period: 'week' }, sunday)
  assert.equal(week1.week, Date.UTC(2026, 11, 14))
  assert.deepEqual(names(week1), [
    [1, 'Alpha', 110000],
    [2, 'Bravo', 111000],
  ])
  // One millisecond into the next week the weekly view starts empty.
  const empty = store.board({ board: 'hard', period: 'week' }, nextMonday)
  assert.equal(empty.week, Date.UTC(2026, 11, 21))
  assert.deepEqual(names(empty), [])
  // A slower lap this week shows on the weekly board but not all time.
  const slow = store.submit(a, lap(113000), nextMonday)
  assert.equal(slow.improved, false)
  assert.equal(slow.best, 110000)
  assert.deepEqual(slow.week, { improved: true, best: 113000, rank: 1 })
  store.submit(c, lap(112000), nextMonday + 1000)
  store.submit(b, lap(111500), nextMonday + 2000)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'week' }, nextMonday + 3000)), [
    [1, 'Bravo', 111500],
    [2, 'Charlie', 112000],
    [3, 'Alpha', 113000],
  ])
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, nextMonday + 3000)), [
    [1, 'Alpha', 110000],
    [2, 'Bravo', 111000],
    [3, 'Charlie', 112000],
  ])
  // Last week's view is still the old one.
  assert.deepEqual(names(store.board({ board: 'hard', period: 'week' }, sunday)), [
    [1, 'Alpha', 110000],
    [2, 'Bravo', 111000],
  ])
  const mine = store.board({ board: 'hard', period: 'week', owner: a }, nextMonday + 3000)
  assert.deepEqual(
    { rank: mine.you.rank, ms: mine.you.ms, nickname: mine.you.nickname },
    { rank: 3, ms: 113000, nickname: 'Alpha' },
  )
  assert.equal(mine.entries[2].date, '2026-12-21')
})

test('equal times rank by who set them first', (t) => {
  const store = fresh(t)
  const [a, b] = ['a', 'b'].map(owner)
  store.rename(a, 'Early', monday)
  store.rename(b, 'Late', monday)
  store.submit(b, lap(115000), monday + 10)
  store.submit(a, lap(115000), monday + 5)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, monday + 20)), [
    [1, 'Early', 115000],
    [2, 'Late', 115000],
  ])
})

test('laps from a browser without a nickname stay private until it chooses one', (t) => {
  const store = fresh(t)
  const [a, b] = ['a', 'b'].map(owner)
  store.rename(a, 'Alpha', monday)
  store.submit(a, lap(115000), monday)
  const anonymous = store.submit(b, lap(114000), monday)
  assert.equal(anonymous.named, false)
  assert.equal(anonymous.rank, 1, 'the rank it would have once named')
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, monday)), [[1, 'Alpha', 115000]])
  const own = store.board({ board: 'hard', period: 'all', owner: b }, monday)
  assert.equal(own.you.nickname, null)
  assert.equal(own.you.rank, 1)
  store.rename(b, 'Bravo', monday)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, monday)), [
    [1, 'Bravo', 114000],
    [2, 'Alpha', 115000],
  ])
})

test('hidden entries disappear from both views and stay hidden', (t) => {
  const store = fresh(t)
  const [a, b] = ['a', 'b'].map(owner)
  store.rename(a, 'Alpha', monday)
  store.rename(b, 'Rude', monday)
  store.submit(a, lap(115000), monday)
  store.submit(b, lap(113000), monday)
  const listed = store.list()
  assert.equal(listed.length, 2)
  const rude = listed.find((e) => e.nickname === 'Rude')
  assert.match(rude.id, /^[a-z2-9]{8}$/)
  assert.deepEqual(Object.keys(rude).sort(), [
    'at',
    'board',
    'gearbox',
    'hidden',
    'id',
    'input',
    'ms',
    'nickname',
  ])
  assert.equal(store.hide(rude.id), true)
  assert.equal(store.hide('nope1234'), false)
  for (const period of ['all', 'week'])
    assert.deepEqual(names(store.board({ board: 'hard', period }, monday)), [[1, 'Alpha', 115000]], period)
  // Improving or renaming never brings a hidden entry back.
  const again = store.submit(b, lap(112000), monday + 1)
  assert.equal(again.improved, true)
  assert.equal(again.rank, null)
  assert.equal(again.week.rank, null)
  store.rename(b, 'Nice Now', monday + 2)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, monday)), [[1, 'Alpha', 115000]])
  assert.equal(store.board({ board: 'hard', period: 'all', owner: b }, monday).you, null)
  assert.equal(store.list({ hidden: true }).length, 1)
  assert.equal(store.list({ board: 'beginner' }).length, 0)
  assert.equal(store.unhide(rude.id), true)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'week' }, monday)), [
    [1, 'Nice Now', 112000],
    [2, 'Alpha', 115000],
  ])
})

test('the top 50 are returned with the total and the viewer outside it', (t) => {
  const store = fresh(t)
  for (let i = 0; i < 60; i++) {
    const o = owner('d' + i)
    store.rename(o, 'Driver ' + i, monday)
    store.submit(o, lap(110000 + i * 100), monday)
  }
  const view = store.board({ board: 'hard', period: 'all', owner: owner('d55') }, monday)
  assert.equal(view.entries.length, 50)
  assert.equal(view.total, 60)
  assert.equal(view.entries[49].rank, 50)
  assert.equal(view.you.rank, 56)
  assert.equal(view.you.nickname, 'Driver 55')
})

test('weekly rows older than eight weeks are pruned', (t) => {
  const store = fresh(t)
  const a = owner('a')
  store.rename(a, 'Alpha', monday)
  store.submit(a, lap(115000), monday)
  const later = monday + 9 * 7 * 86400000
  store.submit(a, lap(116000), later)
  assert.deepEqual(names(store.board({ board: 'hard', period: 'week' }, monday)), [])
  assert.deepEqual(names(store.board({ board: 'hard', period: 'all' }, later)), [[1, 'Alpha', 115000]])
})
