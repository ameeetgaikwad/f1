import test from 'node:test'
import assert from 'node:assert/strict'
import { coverage } from '../../server/admin/public/days.js'

const ist = 'Asia/Kolkata'
const now = Date.parse('2026-01-03T11:17Z')
const start = Date.parse('2025-12-31T18:30Z')

test('range separates earlier dates, a partial first day, a whole day and today in local time', () => {
  const from = start + 1
  assert.deepEqual(coverage(4, now, from, ist), [
    { key: '2025-12-31', tracked: false, partial: false, from: null, to: null },
    { key: '2026-01-01', tracked: true, partial: true, from, to: null },
    { key: '2026-01-02', tracked: true, partial: false, from: null, to: null },
    { key: '2026-01-03', tracked: true, partial: true, from: null, to: now },
  ])
  assert.equal(coverage(3, now, start, ist)[0].partial, false)
  assert.equal(coverage(2, now, from, ist)[0].partial, false)
  assert.deepEqual(
    coverage(30, now, now - 1, ist).filter((d) => d.tracked),
    [{ key: '2026-01-03', tracked: true, partial: true, from: now - 1, to: now }],
  )
})

test('unknown or future start cannot imply tracked zeroes', () => {
  for (const since of [null, NaN, undefined, now + 1]) {
    assert.ok(coverage(7, now, since, ist).every((d) => !d.tracked && !d.partial))
  }
})

test('the 23-hour spring day counts as a full day when tracking began at local midnight', () => {
  const days = coverage(
    2,
    Date.parse('2026-03-09T04:05Z'),
    Date.parse('2026-03-08T05:00Z'),
    'America/New_York',
  )
  assert.deepEqual(
    days.map(({ key, partial }) => [key, partial]),
    [
      ['2026-03-08', false],
      ['2026-03-09', true],
    ],
  )
})
