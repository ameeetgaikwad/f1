// Leaderboard storage in the game volume's players.sqlite. Rows hold a digest
// of a random browser secret, never an IP, account or player-count id.
import { randomInt } from 'node:crypto'
import { join } from 'node:path'
import { weekStart } from '../src/net/leaderboard-week.js'

const KEEP_WEEKS = 8
const WEEK = 7 * 86400000
const handle = 'abcdefghjkmnpqrstuvwxyz23456789'
const newId = () => Array.from({ length: 8 }, () => handle[randomInt(handle.length)]).join('')
const date = (at) => new Date(at).toISOString().slice(0, 10)

const schema = `
CREATE TABLE IF NOT EXISTS leaderboard_entries (
  id TEXT PRIMARY KEY,
  board TEXT NOT NULL,
  owner BLOB NOT NULL,
  nickname TEXT NOT NULL,
  ms INTEGER NOT NULL,
  gearbox TEXT NOT NULL,
  input TEXT NOT NULL,
  at INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  UNIQUE (board, owner)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS leaderboard_entries_rank ON leaderboard_entries (board, hidden, ms, at, id);
CREATE INDEX IF NOT EXISTS leaderboard_owner ON leaderboard_entries (owner);
CREATE TABLE IF NOT EXISTS leaderboard_weeks (
  board TEXT NOT NULL,
  week INTEGER NOT NULL,
  owner BLOB NOT NULL,
  ms INTEGER NOT NULL,
  gearbox TEXT NOT NULL,
  input TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (board, week, owner)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS leaderboard_weeks_rank ON leaderboard_weeks (board, week, ms, at);`

// Laps per quarter second, so a total or a place never counts a whole board on
// the race thread. Week 0 is all time. Hidden laps are included: they are few,
// so reads subtract them. The triggers live in the file and keep the counts
// exact for every writer, including an older server after a rollback.
const SPAN = 250
const more = (week) =>
  `INSERT INTO leaderboard_counts VALUES (new.board, ${week('new')}, new.ms / ${SPAN}, 1)
   ON CONFLICT (board, week, bucket) DO UPDATE SET n = n + 1;`
const fewer = (week) =>
  `UPDATE leaderboard_counts SET n = n - 1
   WHERE board = old.board AND week = ${week('old')} AND bucket = old.ms / ${SPAN};`
const triggers = (table, week) => `
CREATE TRIGGER ${table}_added AFTER INSERT ON ${table} BEGIN ${more(week)} END;
CREATE TRIGGER ${table}_faster AFTER UPDATE OF ms ON ${table} BEGIN ${fewer(week)} ${more(week)} END;
CREATE TRIGGER ${table}_removed AFTER DELETE ON ${table} BEGIN ${fewer(week)} END;`
const counts = `
CREATE TABLE leaderboard_counts (
  board TEXT NOT NULL,
  week INTEGER NOT NULL,
  bucket INTEGER NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (board, week, bucket)
) WITHOUT ROWID;
INSERT INTO leaderboard_counts
  SELECT board, 0, ms / ${SPAN}, count(*) FROM leaderboard_entries GROUP BY 1, 3;
INSERT INTO leaderboard_counts
  SELECT board, week, ms / ${SPAN}, count(*) FROM leaderboard_weeks GROUP BY 1, 2, 3;
${triggers('leaderboard_entries', () => 0)}
${triggers('leaderboard_weeks', (row) => row + '.week')}`

// Visible rows: a named browser's entry that the owner has not hidden.
const allTime = `FROM leaderboard_entries e
  WHERE e.board = ? AND e.hidden = 0`
const weekly = `FROM leaderboard_weeks w
  JOIN leaderboard_entries e ON e.board = w.board AND e.owner = w.owner
  WHERE w.board = ? AND w.week = ? AND e.hidden = 0`
// From the start of the viewer's own quarter second up to their lap.
const ahead = (t) =>
  `AND ${t}.ms BETWEEN ? AND ? AND (${t}.ms < ? OR (${t}.ms = ? AND (${t}.at < ? OR (${t}.at = ? AND e.id < ?))))`

// `timeout` is for the CLI only. The server never waits for a lock, because
// SQLite runs on the same thread as every room's race clock.
export function openStore(file, { readOnly = false, timeout = 0 } = {}) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(file, { readOnly })
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {}
      throw error
    }
  }
  const hasCounts = () => !!db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'leaderboard_counts'").get()
  let counted
  try {
    if (timeout) db.exec('PRAGMA busy_timeout=' + Math.round(timeout))
    if (!readOnly) db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;' + schema)
    // Built once per file, all or nothing. If that fails, for example on a locked
    // or read-only file, this connection counts the rows instead.
    if (!readOnly && !hasCounts()) {
      try {
        transaction(() => db.exec(counts))
      } catch (error) {
        console.error('Leaderboard counts unavailable', error.code)
      }
    }
    counted = hasCounts()
  } catch (error) {
    db.close()
    throw error
  }
  const sql = {}
  const query = (key, text) => (sql[key] ??= db.prepare(text))
  // Visible laps in the quarter seconds before `bucket`. No lap reaches `all`.
  const all = 1e9
  const shownBefore = (bucket, board, week) => {
    const ms = bucket * SPAN
    if (!counted)
      return week === undefined
        ? query('countAll', `SELECT count(*) AS n ${allTime} AND e.ms < ?`).get(board, ms).n
        : query('countWeek', `SELECT count(*) AS n ${weekly} AND w.ms < ?`).get(board, week, ms).n
    const laps = `SELECT (SELECT coalesce(sum(n), 0) FROM leaderboard_counts
      WHERE board = ? AND week = ? AND bucket < ?) - count(*) AS n FROM leaderboard_entries e`
    return week === undefined
      ? query('lapsAll', `${laps} WHERE e.board = ? AND e.hidden = 1 AND e.ms < ?`).get(
          board,
          0,
          bucket,
          board,
          ms,
        ).n
      : query(
          'lapsWeek',
          // CROSS JOIN starts from the few hidden entries.
          `${laps} CROSS JOIN leaderboard_weeks w ON w.board = e.board AND w.week = ? AND w.owner = e.owner
           WHERE e.board = ? AND e.hidden = 1 AND w.ms < ?`,
        ).get(board, week, bucket, week, board, ms).n
  }
  const rankOf = (row, week) => {
    const bucket = Math.floor(row.ms / SPAN)
    const lap = [bucket * SPAN, row.ms, row.ms, row.ms, row.at, row.at, row.id]
    const near =
      week === undefined
        ? query('rankAll', `SELECT count(*) AS n ${allTime} ${ahead('e')}`).get(row.board, ...lap)
        : query('rankWeek', `SELECT count(*) AS n ${weekly} ${ahead('w')}`).get(row.board, week, ...lap)
    return shownBefore(bucket, row.board, week) + near.n + 1
  }
  const entryOf = (owner, board) =>
    query(
      'entry',
      `SELECT e.id, e.board, e.ms, e.gearbox, e.input, e.at, e.hidden, e.nickname
       FROM leaderboard_entries e
       WHERE e.board = ? AND e.owner = ?`,
    ).get(board, owner)
  const weekOf = (owner, board, week) =>
    query(
      'weekEntry',
      `SELECT e.id, w.board, w.ms, w.gearbox, w.input, w.at, e.hidden, e.nickname
       FROM leaderboard_weeks w
       JOIN leaderboard_entries e ON e.board = w.board AND e.owner = w.owner
       WHERE w.board = ? AND w.week = ? AND w.owner = ?`,
    ).get(board, week, owner)
  const publicRow = (row, rank) => ({
    rank,
    nickname: row.nickname,
    ms: row.ms,
    gearbox: row.gearbox,
    input: row.input,
    date: date(row.at),
  })

  return {
    // One entry per browser per board, replaced only by a faster lap. The
    // weekly row follows the same rule within the current UTC week.
    submit(owner, { board, ms, gearbox, input, nickname }, now = Date.now()) {
      const week = weekStart(now)
      return transaction(() => {
        // The browser owns the name. Only lap entries carry a copy.
        query('rename', 'UPDATE leaderboard_entries SET nickname = ? WHERE owner = ? AND nickname <> ?').run(
          nickname,
          owner,
          nickname,
        )
        let improved
        for (let attempt = 0; ; attempt++) {
          try {
            improved = query(
              'upsertEntry',
              `INSERT INTO leaderboard_entries (id, board, owner, nickname, ms, gearbox, input, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (board, owner) DO UPDATE SET ms = excluded.ms, gearbox = excluded.gearbox,
                 input = excluded.input, at = excluded.at
               WHERE excluded.ms < leaderboard_entries.ms`,
            ).run(newId(), board, owner, nickname, ms, gearbox, input, now).changes
            break
          } catch (error) {
            // A clash of random handles is retried. Anything else is real.
            if (attempt > 2 || !/UNIQUE.*\.id\b/.test(error.message)) throw error
          }
        }
        const weekImproved = query(
          'upsertWeek',
          `INSERT INTO leaderboard_weeks VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (board, week, owner) DO UPDATE SET ms = excluded.ms, gearbox = excluded.gearbox,
             input = excluded.input, at = excluded.at
           WHERE excluded.ms < leaderboard_weeks.ms`,
        ).run(board, week, owner, ms, gearbox, input, now).changes
        const oldest = week - KEEP_WEEKS * WEEK
        // Counts go first, so the triggers have none left to adjust lap by lap.
        if (counted)
          query(
            'pruneCounts',
            'DELETE FROM leaderboard_counts WHERE board = ? AND week > 0 AND week < ?',
          ).run(board, oldest)
        query('prune', 'DELETE FROM leaderboard_weeks WHERE board = ? AND week < ?').run(board, oldest)
        const entry = entryOf(owner, board)
        const current = weekOf(owner, board, week)
        return {
          board,
          best: entry.ms,
          improved: improved > 0,
          rank: entry.hidden ? null : rankOf(entry),
          week: {
            improved: weekImproved > 0,
            best: current.ms,
            rank: entry.hidden ? null : rankOf(current, week),
          },
        }
      })
    },
    // Top entries plus the viewer's own row, even below the top 50.
    board({ board, period = 'all', owner, limit = 50 }, now = Date.now()) {
      const week = weekStart(now)
      const rows =
        period === 'week'
          ? query(
              'topWeek',
              `SELECT e.id, w.ms, w.gearbox, w.input, w.at, e.nickname ${weekly} ORDER BY w.ms, w.at, e.id LIMIT ?`,
            ).all(board, week, limit)
          : query(
              'topAll',
              `SELECT e.id, e.ms, e.gearbox, e.input, e.at, e.nickname ${allTime} ORDER BY e.ms, e.at, e.id LIMIT ?`,
            ).all(board, limit)
      const total = shownBefore(all, board, period === 'week' ? week : undefined)
      let you = null
      if (owner) {
        const own = period === 'week' ? weekOf(owner, board, week) : entryOf(owner, board)
        if (own && !own.hidden)
          you = publicRow({ ...own, board }, rankOf({ ...own, board }, period === 'week' ? week : undefined))
      }
      return {
        board,
        period,
        week,
        total,
        entries: rows.map((row, i) => publicRow(row, i + 1)),
        you,
      }
    },
    // Owner tools. The handle is not secret, but no public view shows it.
    list({ board, hidden } = {}) {
      return query(
        'list',
        `SELECT e.id, e.board, e.nickname, e.ms, e.gearbox, e.input, e.at, e.hidden
         FROM leaderboard_entries e
         WHERE (? IS NULL OR e.board = ?) AND (? IS NULL OR e.hidden = ?)
         ORDER BY e.board, e.ms, e.at, e.id`,
      )
        .all(board ?? null, board ?? null, hidden === undefined ? null : 1, hidden ? 1 : 0)
        .map((row) => ({ ...row, hidden: row.hidden === 1 }))
    },
    // Part of list() for one admin screen. `search` matches part of a name in
    // any letter case or part of an id. A start past the end gives the last page.
    // This reads every entry, so only leaderboard-reader.js may call it.
    page({ board, hidden, search = '', start = 0, limit = 10 } = {}) {
      db.function('has', { deterministic: true }, (text, part) => Number(text.toLowerCase().includes(part)))
      const matching = `FROM leaderboard_entries
        WHERE (?1 IS NULL OR board = ?1) AND (?2 IS NULL OR hidden = ?2)
          AND (?3 = '' OR has(nickname, ?3) OR has(id, ?3))`
      const values = [board ?? null, hidden === undefined ? null : Number(hidden), search.toLowerCase()]
      const total = db.prepare(`SELECT count(*) AS n ${matching}`).get(...values).n
      const first = Math.min(start, limit * Math.max(0, Math.ceil(total / limit) - 1))
      const entries = db
        .prepare(
          `SELECT id, board, nickname, ms, gearbox, input, at, hidden ${matching}
           ORDER BY board, ms, at, id LIMIT ?4 OFFSET ?5`,
        )
        .all(...values, limit, first)
        .map((row) => ({ ...row, hidden: row.hidden === 1 }))
      return { total, start: first, entries }
    },
    hide(id) {
      return (
        query('hide', 'UPDATE leaderboard_entries SET hidden = 1 WHERE id = ?').run(String(id)).changes > 0
      )
    },
    unhide(id) {
      return (
        query('unhide', 'UPDATE leaderboard_entries SET hidden = 0 WHERE id = ?').run(String(id)).changes > 0
      )
    },
    close() {
      db.close()
    },
  }
}

// The game server's own connection, opened on first use. A missing or
// unwritable volume leaves the leaderboard unavailable and races untouched.
const directory = process.env.PLAYER_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH
export const dataFile = directory ? join(directory, 'players.sqlite') : null
let shared
let retryAfter = 0
export function sharedStore() {
  if (!dataFile || Date.now() < retryAfter) return null
  if (!shared) {
    try {
      shared = openStore(dataFile)
    } catch (error) {
      // A lock on the first request must not disable ranking until restart.
      // Reopen only on a later request, never in a timer or busy loop.
      retryAfter = Date.now() + 1000
      console.error('Leaderboard unavailable', error.code)
      return null
    }
  }
  return shared
}
function owned() {
  const store = sharedStore()
  if (!store) throw Error('Leaderboard storage is unavailable')
  return store
}

// For the admin panel (L7). Each call uses the server's connection and throws
// if the volume is unavailable. Entries carry their handle and hidden flag.
export const listEntries = (options) => owned().list(options)
export const hideEntry = (id) => owned().hide(id)
export const unhideEntry = (id) => owned().unhide(id)
