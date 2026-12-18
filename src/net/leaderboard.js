// Keep one best per UTC week. All-time records are maintained by the server.
// Nothing retries on a timer, and a missed submission never stops a race.
import { difficulties } from '../race/difficulty.js'
import { loadName } from './driver-name.js'
import { weekStart } from './leaderboard-week.js'

const TOKEN = 'rgp1-leaderboard-token'
const BEST = 'rgp1-board-weekly'
const PENDING = 'rgp1-board-pending'
const boards = Object.keys(difficulties)
const secretShape = /^[0-9a-f]{32}$/

function read(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {}
}
function readJson(key) {
  try {
    const value = JSON.parse(read(key))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}
// A random secret, separate from the player-count id. Without storage there
// is no lasting identity, so nothing is submitted.
function secret(create) {
  let value = read(TOKEN)
  if (secretShape.test(value || '')) return value
  if (!create) return null
  value = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  )
  write(TOKEN, value)
  return read(TOKEN) === value ? value : null
}
async function call(path, { body, token, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(path, {
    method,
    headers: {
      ...(token && { 'X-Leaderboard-Token': token }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
    keepalive: !!body,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    mode: 'same-origin',
    signal: AbortSignal.timeout(8000),
  })
  let json = null
  try {
    json = await response.json()
  } catch {}
  return { status: response.status, json }
}

// A 200 response alone is not a receipt for this browser's lap. A valid
// reply can also describe a faster time already held by the server.
function confirms(result, board, ms) {
  const valid = (row) =>
    Number.isSafeInteger(row?.best) &&
    row.best > 0 &&
    typeof row.improved === 'boolean' &&
    (!row.improved || row.best === ms) &&
    (row.rank === null || (Number.isSafeInteger(row.rank) && row.rank > 0))
  return (
    result?.board === board &&
    valid(result) &&
    valid(result.week) &&
    result.best <= result.week.best &&
    result.week.best <= ms
  )
}

// One tracker per session. Ignore laps that predate taking the seat, and
// consume each finish once even if it appears in many network snapshots.
export function lapTracker() {
  let seat
  let seen = 0
  let qualified = false
  return {
    bind(car) {
      // The first snapshot after a reconnect can contain an unseen finish.
      // A rematch gets a new tracker even when the seat ID stays the same.
      if (car.id && car.id === seat) return
      seat = car.id
      seen = car.validLap?.number ?? 0
    },
    take(state, car) {
      if (!state || !car || car.bot) return
      if (!qualified) {
        const flying =
          state.phase === 'qualifying'
            ? car.finish && !car.invalid && car.last
            : !car.qualifying?.invalid && car.qualifying?.time
        if (flying) {
          qualified = true
          return flying
        }
      }
      if (car.validLap?.number > seen) {
        seen = car.validLap.number
        return car.validLap.time
      }
    },
  }
}

// Each board has its own keys. Never rewrite another tab's pending laps
// from a snapshot taken at page load. Carry over the first release's cache.
function migrate(key, week) {
  if (!read(key)) return
  const old = readJson(key)
  for (const board of boards) {
    const lap = old[board]
    if (lap?.week !== week) continue
    const dest = key + '-' + board
    const existing = readJson(dest)
    if (existing.week === week && existing.ms <= lap.ms) continue
    const value = JSON.stringify(lap)
    write(dest, value)
    if (read(dest) !== value) return
  }
  write(key, null)
}

export function lapReporter(changed = () => {}, now = Date.now) {
  migrate(BEST, weekStart(now()))
  migrate(PENDING, weekStart(now()))
  let outcomes = {}
  const sending = {}
  const queued = {}
  const refused = new Map()
  function current(key, board) {
    const lap = readJson(key + '-' + board)
    return lap.week === weekStart(now()) ? lap : null
  }

  function update(board, outcome, session = outcomes) {
    if (session !== outcomes) return
    outcomes[board] = outcome
    changed(board)
  }

  function retry(board) {
    const lap = current(PENDING, board)
    if (lap) return send(board, lap, outcomes)
    // Monday or another tab can clear the waiting lap while the panel
    // stays open. Retire the action without guessing what happened.
    if (['pending', 'needs-name', 'offline'].includes(outcomes[board]?.state)) {
      update(board, { state: 'cleared' })
    }
  }

  async function send(board, lap, session) {
    if (!lap) return
    if (sending[board]) {
      // Only a new offer from this tab can queue a follow-up. A retry
      // during a request must not reassign the result to a later race.
      const active = sending[board]
      if (active.week !== lap.week || active.ms > lap.ms) {
        queued[board] = { lap, session }
        update(board, { state: 'sending', ms: lap.ms }, session)
      }
      return
    }
    function notify(outcome) {
      if (queued[board]) return
      if (session === outcomes) return update(board, outcome)
      // A slower rematch may be showing the pending best. Once that
      // request finishes, retire the retry without crediting the new race.
      const displayed = outcomes[board]
      if (displayed?.state !== 'pending' || displayed.ms !== ms || lap.week !== weekStart(now())) return
      if (outcome.state === 'ranked') update(board, { state: 'unchanged', ms: outcome.result.week.best })
      else if (outcome.state === 'rejected' || outcome.state === 'unconfirmed')
        update(board, { state: 'cleared' })
    }
    const { ms, gearbox, input } = lap
    const token = secret(true)
    const nickname = loadName()
    if (!token || !nickname) {
      const saved = current(PENDING, board)?.ms === ms
      return notify({ state: token && saved ? 'needs-name' : 'storage', ms })
    }
    sending[board] = lap
    notify({ state: 'sending', ms })
    let result
    try {
      result = await call('/api/leaderboard/laps', {
        token,
        body: { board, ms, gearbox, input, invalid: false, nickname },
      })
    } catch {
      result = { status: 0 }
    }
    delete sending[board]
    const { status, json } = result
    const pending = current(PENDING, board)
    const sameWeek = pending?.week === lap.week
    if (status === 200 && confirms(json, board, ms)) {
      const best = current(BEST, board)
      if (lap.week === weekStart(now()) && (!best || json.week.best < best.ms))
        write(BEST + '-' + board, JSON.stringify({ week: lap.week, ms: json.week.best }))
      if (sameWeek && pending.ms >= json.week.best) write(PENDING + '-' + board, null)
      notify({ state: 'ranked', ms, result: json, nickname })
    } else if (status === 422 && json?.error === 'nickname') {
      // Keep the lap. Never clear the game-wide name or retry in a loop.
      notify({ state: sameWeek && pending.ms === ms ? 'needs-name' : 'storage', ms })
    } else if (status === 422) {
      const rejection = { state: 'rejected', ms, error: json?.error }
      refused.set(board + ms, rejection)
      if (sameWeek && pending.ms === ms) write(PENDING + '-' + board, null)
      notify(rejection)
    } else if (sameWeek && pending.ms === ms) notify({ state: 'offline', ms })
    else if (sameWeek && pending.ms < ms) notify({ state: 'pending', ms: pending.ms })
    else notify({ state: 'unconfirmed', ms })

    const next = queued[board]
    delete queued[board]
    if (next) {
      const waiting = current(PENDING, board)
      if (waiting?.ms === next.lap.ms && waiting.week === next.lap.week)
        await send(board, next.lap, next.session)
      else if (waiting) update(board, { state: 'pending', ms: waiting.ms }, next.session)
      else {
        const best = current(BEST, board)
        update(
          board,
          best && best.ms <= next.lap.ms ? { state: 'unchanged', ms: best.ms } : { state: 'cleared' },
          next.session,
        )
      }
    }
  }

  return {
    offer(board, seconds, { manual, input }) {
      const ms = Math.round(seconds * 1000)
      if (!Number.isSafeInteger(ms) || ms <= 0) return
      const rejection = refused.get(board + ms)
      if (rejection) {
        if (outcomes[board] !== rejection) update(board, rejection)
        return
      }
      const best = current(BEST, board)?.ms ?? Infinity
      const pending = current(PENDING, board)?.ms ?? Infinity
      if (ms >= Math.min(best, pending)) {
        // A new race clears the panel, but a faster lap may still need a
        // name or an explicit retry. Keep any result from this race.
        if (!outcomes[board] || ['rejected', 'cleared', 'unconfirmed'].includes(outcomes[board].state)) {
          update(
            board,
            pending < best
              ? { state: loadName() ? 'pending' : 'needs-name', ms: pending }
              : { state: 'unchanged', ms: best },
          )
        }
        return
      }
      const lap = { ms, gearbox: manual ? 'manual' : 'automatic', input, week: weekStart(now()) }
      write(PENDING + '-' + board, JSON.stringify(lap))
      void send(board, lap, outcomes)
    },
    outcome: (board) => outcomes[board] ?? null,
    begin() {
      outcomes = {}
    },
    retry: () => Promise.all(boards.map(retry)),
    // One read for the in-game screen. null means unavailable.
    async board(board, period) {
      const token = secret(false)
      try {
        const { status, json } = await call(`/api/leaderboard?board=${board}&period=${period}`, { token })
        if (status !== 200 || !json) return null
        return json
      } catch {
        return null
      }
    },
  }
}
