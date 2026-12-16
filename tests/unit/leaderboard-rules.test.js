import test from 'node:test'
import assert from 'node:assert/strict'
import { BOARDS, FLOOR_MS, checkLap, checkNickname, weekStart } from '../../server/leaderboard-rules.js'

const lap = (fields = {}) => ({
  board: 'intermediate',
  ms: 118234,
  invalid: false,
  gearbox: 'automatic',
  input: 'keyboard',
  ...fields,
})

test('the three boards are the game difficulties', () => {
  assert.deepEqual(BOARDS, ['beginner', 'intermediate', 'hard'])
})

test('a valid lap passes with its tags', () => {
  assert.deepEqual(checkLap(lap()), {
    ok: true,
    board: 'intermediate',
    ms: 118234,
    gearbox: 'automatic',
    input: 'keyboard',
  })
  assert.equal(checkLap(lap({ board: 'beginner', ms: FLOOR_MS.beginner })).ok, true)
})

test('laps below the floor, invalid laps and unknown boards are rejected', () => {
  const reason = (fields) => checkLap(lap(fields)).error
  assert.equal(reason({ ms: FLOOR_MS.intermediate - 1 }), 'too-fast')
  assert.equal(reason({ board: 'hard', ms: 60000 }), 'too-fast')
  assert.equal(reason({ board: 'beginner', ms: FLOOR_MS.beginner - 1 }), 'too-fast')
  for (const invalid of [true, undefined, 0, 'false', null]) assert.equal(reason({ invalid }), 'invalid-lap')
  for (const board of ['expert', 'Hard', '', undefined, 'constructor', '__proto__', ['hard']])
    assert.equal(reason({ board }), 'board', String(board))
  for (const ms of [118234.5, '118234', NaN, Infinity, -1, 0, 20 * 60 * 1000 + 1, null])
    assert.equal(reason({ ms }), 'time', String(ms))
  assert.equal(reason({ gearbox: 'cvt' }), 'tags')
  assert.equal(reason({ input: 'wheel' }), 'tags')
  assert.equal(checkLap(null).error, 'body')
  assert.equal(checkLap([]).error, 'body')
})

test('nicknames are normalised, trimmed and limited to a safe set', () => {
  const name = (raw) => checkNickname(raw)
  assert.deepEqual(name('  Max   Power  '), { ok: true, value: 'Max Power' })
  assert.deepEqual(name('Ｓｅｎｎａ'), { ok: true, value: 'Senna' }, 'NFKC folds full-width letters')
  assert.deepEqual(name('Kimi_7'), { ok: true, value: 'Kimi_7' })
  assert.deepEqual(name("O'Neil-Ré.2"), { ok: true, value: "O'Neil-Ré.2" })
  assert.deepEqual(name('Pérez'.normalize('NFD')), { ok: true, value: 'Pérez' })
  assert.deepEqual(name('周冠宇'), { ok: true, value: '周冠宇' })
  assert.deepEqual(name('Ли'), { ok: true, value: 'Ли' })
  assert.equal(name('a').reason, 'length')
  assert.equal(name('   ').reason, 'length')
  assert.equal(name('A'.repeat(17)).reason, 'length')
  assert.equal(name('Sixteen chars ok').ok, true)
  for (const bad of [
    '<script>',
    'a&b',
    'Max"',
    'Max\u202eRTL',
    'Zero\u200bWidth',
    'Tab\tName',
    'Line\nBreak',
    '-Leading',
    'Trailing.',
    'Two  spaces'.replace(' ', '\u00a0\u2028'),
    'dots..here',
    'Emoji \u{1f3ce}',
    'Za\u0301\u0302\u0303\u0304lgo',
    'slash/x',
    '#1',
  ])
    assert.equal(name(bad).reason, 'characters', JSON.stringify(bad))
  for (const bad of [undefined, null, 42, ['Max'], { name: 'Max' }])
    assert.equal(name(bad).reason, 'characters')
})

test('a small word filter blocks obvious abuse without catching ordinary names', () => {
  for (const bad of [
    'fuckface',
    'FUCK',
    'Sh1t driver',
    'n1gg3r',
    'Fäggot',
    'big dick',
    'Cum Lord',
    'Hitler88',
    'nazi',
    'rape',
    'admin',
    'Moderator',
    'Redline GP',
    'K.Y.S',
  ])
    assert.equal(checkNickname(bad).reason, 'blocked', bad)
  for (const good of [
    'Scunthorpe',
    'Essex',
    'Hancock',
    'Dickson',
    'Grape',
    'Cassie',
    'Titan',
    'Spicy',
    'Sussex Racer',
    'Peacock',
    'Niigata',
    'Yoshitaka',
    'Ignazio',
    'Therapist',
    'Pornchai',
    'Lewis',
  ])
    assert.equal(checkNickname(good).ok, true, good)
})

test('weeks start on Monday at 00:00 UTC', () => {
  const monday = Date.UTC(2026, 11, 14)
  assert.equal(weekStart(monday), monday)
  assert.equal(weekStart(Date.UTC(2026, 11, 20, 23, 59, 59, 999)), monday)
  assert.equal(weekStart(Date.UTC(2026, 11, 21)), Date.UTC(2026, 11, 21))
  assert.equal(weekStart(Date.UTC(2026, 11, 16, 12)), monday)
  assert.equal(weekStart(Date.UTC(2027, 0, 1)), Date.UTC(2026, 11, 28))
})

test('the shared view names the same boards as the game', async () => {
  const { difficulties } = await import('../../src/race/difficulty.js')
  const { boards, boardName } = await import('../../src/ui/leaderboard-view.js')
  assert.deepEqual(boards, BOARDS)
  for (const board of BOARDS) assert.equal(boardName(board), difficulties[board].name)
  assert.equal(boardName('constructor'), '')
})
