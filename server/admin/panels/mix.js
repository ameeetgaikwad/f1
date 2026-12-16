import { registerPanel } from '../registry.js'
import { DRIVER, MODES, RACE, VALUES, metrics } from '../../gameplay-mix.js'

const DAY = 86400000
const known = new Set(metrics)

// All-time totals sum the half-hour store. Only whitelisted names come back.
function allTime(db) {
  const totals = {}
  const rows = db
    .prepare(
      "SELECT metric, SUM(total) AS total FROM stats_slots WHERE metric >= 'mix.' AND metric < 'mix/' GROUP BY metric",
    )
    .all()
  for (const { metric, total } of rows) if (known.has(metric)) totals[metric] = Number(total)
  return totals
}
// Written by the race counter the first time a server with the mix started.
const mixSince = (db) =>
  db.prepare("SELECT value FROM race_notes WHERE key = 'mix-since'").get()?.value ?? null

// Raw half-hour slots for the last 32 UTC days: the browser groups them into
// its own calendar days, like the trends panel.
registerPanel({
  id: 'mix',
  title: 'Gameplay mix',
  order: 300,
  refresh: 300,
  data: ({ stats, read, now }) => ({
    now,
    since: read(mixSince),
    totals: read(allTime),
    series: stats.series(metrics, now - 32 * DAY, now),
    modes: MODES,
    values: VALUES,
    race: RACE,
    driver: DRIVER,
  }),
})
