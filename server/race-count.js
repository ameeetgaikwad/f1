import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = process.env.PLAYER_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH
const file = directory && join(directory, 'players.sqlite')
// Browsers report only their own solo driving. The server counts online races.
const reported = new Set(['solo', 'solo-finish', 'practice'])
let add

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!file) throw Error('Set PLAYER_DATA_DIR or mount a Railway volume to enable counting')
  const at = process.argv.indexOf('--baseline')
  const baseline = at > 0 ? (process.argv[at + 1] ?? '') : undefined
  const { DatabaseSync } = await import('node:sqlite')
  let db, since
  const note = (key) => db.prepare('SELECT value FROM race_notes WHERE key = ?').get(key)?.value
  try {
    db = new DatabaseSync(file, { readOnly: true })
    since = note('since')
  } catch {}
  if (!since) {
    console.error('Race counting has not started. Deploy the server with a volume first.')
    process.exit(1)
  }
  if (baseline !== undefined) {
    // It can be stored only once, so reject typos that are obviously wrong.
    if (!/^\d{1,7}$/.test(baseline)) {
      console.error('The baseline must be a whole number of races below 10 million.')
      process.exit(1)
    }
    db.close()
    db = new DatabaseSync(file)
    db.exec('PRAGMA busy_timeout=2000')
    const stored = db
      .prepare("INSERT INTO race_notes VALUES ('baseline', ?) ON CONFLICT DO NOTHING")
      .run(baseline)
    if (!stored.changes) {
      console.error('Baseline already recorded: ' + note('baseline'))
      process.exit(1)
    }
  }
  const totals = Object.fromEntries(
    db
      .prepare('SELECT kind, total FROM races')
      .all()
      .map((r) => [r.kind, r.total]),
  )
  const n = (kind) => totals[kind] ?? 0
  const estimate = Number(note('baseline') ?? 0)
  const time = since.slice(0, 19).replace('T', ' ') + ' UTC'
  const lines = ['Races: ' + (estimate + n('solo') + n('online'))]
  if (note('baseline') !== undefined)
    lines.push(`  ${estimate} before ${time} (estimate: driving sessions in HTTP logs)`)
  lines.push(
    `  ${n('solo') + n('online')} since ${time} (counted: ${n('solo')} solo, ${n('online')} online)`,
    `Finished since then: ${n('solo-finish') + n('online-finish')} (${n('solo-finish')} solo, ${n('online-finish')} online)`,
    `Practice sessions since then: ${n('practice')}`,
  )
  console.log(lines.join('\n'))
  db.close()
} else if (file) {
  // A missing or unwritable volume must never prevent races from starting.
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file)
    // No busy timeout: if the database is locked, drop the count, never stall a race tick.
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
    db.exec(`CREATE TABLE IF NOT EXISTS races (kind TEXT PRIMARY KEY, total INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS race_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`)
    // The first start marks where exact counts begin and any log estimate ends.
    db.prepare("INSERT INTO race_notes VALUES ('since', ?) ON CONFLICT DO NOTHING").run(
      new Date().toISOString(),
    )
    const upsert = db.prepare('INSERT INTO races VALUES (?, 1) ON CONFLICT DO UPDATE SET total = total + 1')
    add = (kind) => upsert.run(kind)
  } catch (error) {
    console.error('Race count disabled', error.code)
  }
}

export function countRace(kind) {
  try {
    add?.(kind)
  } catch (error) {
    console.error('Race count unavailable', error.code)
  }
}

export function recordRace(req, res) {
  const finish = (status) => res.writeHead(status, { 'Cache-Control': 'no-store' }).end()
  req.resume()
  if (req.method !== 'POST') return finish(405)
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin') return finish(403)
  if (!reported.has(req.headers['x-race'])) return finish(400)
  if (!add) return finish(file ? 503 : 204)
  try {
    add(req.headers['x-race'])
    return finish(204)
  } catch (error) {
    console.error('Race count unavailable', error.code)
    return finish(503)
  }
}
