// Daily traffic totals kept after Railway's logs expire. One row per timezone
// and calendar day, in the existing players.sqlite. Rows hold counts, rates
// and response times only, never an address, user agent or path.

let sqlite
try {
  sqlite = await import('node:sqlite')
} catch {}

const disabled = Object.freeze({
  enabled: false,
  save: () => false,
  load: () => [],
  zones: () => [],
  lastSaved: () => null,
  close() {},
})

const COLUMNS = [
  'visits',
  'visitors',
  'requests',
  'client_errors',
  'app_client_errors',
  'server_errors',
  'probes',
  'p50',
  'p95',
]
const fields = {
  visits: 'visits',
  visitors: 'visitors',
  requests: 'requests',
  client_errors: 'clientErrors',
  app_client_errors: 'appClientErrors',
  server_errors: 'serverErrors',
  probes: 'probes',
  p50: 'p50',
  p95: 'p95',
}

export function openHistory(file, { log = console.error, now = Date.now } = {}) {
  if (!file || !sqlite) return disabled
  let db, upsert, range, oldest, latest
  try {
    db = new sqlite.DatabaseSync(file)
    // No busy timeout, like the counters: a locked file skips this save, and
    // the next refresh saves the same days again.
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
    db.exec(`CREATE TABLE IF NOT EXISTS traffic_days (
        zone TEXT NOT NULL, day TEXT NOT NULL,
        visits INTEGER NOT NULL, visitors INTEGER NOT NULL, requests INTEGER NOT NULL,
        client_errors INTEGER NOT NULL, app_client_errors INTEGER NOT NULL,
        server_errors INTEGER NOT NULL, probes INTEGER NOT NULL,
        p50 INTEGER, p95 INTEGER, saved TEXT NOT NULL,
        PRIMARY KEY (zone, day)) WITHOUT ROWID`)
    upsert = db.prepare(
      `INSERT INTO traffic_days (zone, day, ${COLUMNS.join(', ')}, saved)
       VALUES (?, ?, ${COLUMNS.map(() => '?').join(', ')}, ?)
       ON CONFLICT (zone, day) DO UPDATE SET ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(', ')}, saved = excluded.saved`,
    )
    range = db.prepare(
      `SELECT day, ${COLUMNS.join(', ')} FROM traffic_days WHERE zone = ? AND day >= ? AND day <= ? ORDER BY day`,
    )
    oldest = db.prepare('SELECT zone FROM traffic_days GROUP BY zone ORDER BY max(saved) ASC LIMIT ?')
    latest = db.prepare('SELECT max(saved) AS saved FROM traffic_days WHERE ? IS NULL OR zone = ?')
  } catch (error) {
    log('Traffic history disabled', error?.code ?? error?.message)
    try {
      db?.close()
    } catch {}
    return disabled
  }
  const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0)
  const duration = (value) => (Number.isFinite(value) && value >= 0 ? Math.round(value) : null)
  return {
    enabled: true,
    /** Upsert complete days: [{ day, visits, visitors, ... }]. Never throws. */
    save(zone, days, readAt = now()) {
      if (!days.length) return true
      const saved = new Date(readAt).toISOString()
      try {
        db.exec('BEGIN')
        for (const d of days)
          upsert.run(
            zone,
            d.day,
            ...COLUMNS.map((c) =>
              c === 'p50' || c === 'p95' ? duration(d[fields[c]]) : count(d[fields[c]]),
            ),
            saved,
          )
        db.exec('COMMIT')
        return true
      } catch (error) {
        try {
          db.exec('ROLLBACK')
        } catch {}
        log('Traffic history unavailable', error?.code ?? error?.message)
        return false
      }
    },
    /** Saved days for `zone` from `from` to `to` (YYYY-MM-DD, inclusive), oldest first. */
    load(zone, from, to) {
      try {
        return range.all(zone, from, to).map((row) => ({
          day: row.day,
          ...Object.fromEntries(COLUMNS.map((c) => [fields[c], row[c]])),
        }))
      } catch (error) {
        log('Traffic history unavailable', error?.code ?? error?.message)
        return []
      }
    },
    /** Timezones with saved days, least recently saved first. */
    zones(limit = 4) {
      try {
        return oldest.all(limit).map((row) => row.zone)
      } catch {
        return []
      }
    },
    lastSaved(zone = null) {
      try {
        const value = Date.parse(latest.get(zone, zone)?.saved)
        return Number.isFinite(value) ? value : null
      } catch {
        return null
      }
    },
    close() {
      db.close()
    },
  }
}
