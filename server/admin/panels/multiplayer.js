import { registerPanel } from '../registry.js'
import { metrics } from '../../multiplayer-stats.js'

const DAY = 86400000
const placeholders = metrics.map(() => '?').join(',')

function totals(db) {
  const rows = db
    .prepare(
      `SELECT metric, SUM(total) AS n FROM stats_slots WHERE metric IN (${placeholders}) GROUP BY metric`,
    )
    .all(...metrics)
  return Object.fromEntries(rows.map(({ metric, n }) => [metric, n]))
}

registerPanel({
  id: 'multiplayer',
  title: 'Multiplayer',
  order: 250,
  refresh: 300,
  data({ stats, read, now }) {
    const since = read((db) =>
      Date.parse(db.prepare("SELECT value FROM stats_notes WHERE key = 'multiplayer-since'").get()?.value),
    )
    if (!stats.enabled || !Number.isFinite(since)) return null
    return {
      now,
      since,
      totals: read(totals),
      series: stats.series(metrics, now - 32 * DAY, now),
    }
  },
})
