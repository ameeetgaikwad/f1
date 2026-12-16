// Keep one best per UTC week. All-time records are maintained by the server.
// Nothing retries on a timer, and a missed submission never stops a race.
import { loadName } from './driver-name.js'
import { weekStart } from './leaderboard-week.js'

const TOKEN = 'rgp1-leaderboard-token'
const BEST = 'rgp1-board-weekly'
const PENDING = 'rgp1-board-pending'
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

// The valid lap times (seconds) a driver has set in this session. `base` is
// car.best when the driver was bound to the car, so a lap an online computer
// substitute set while the player was away is never theirs. A clean
// qualifying lap never becomes car.best, so it is read separately.
export function sessionLaps(state, car, base = 0) {
  if (!state || !car || car.bot) return []
  const laps = car.best && car.best !== base ? [car.best] : []
  const flying =
    state.phase === 'qualifying'
      ? car.finish && !car.invalid && car.last
      : !car.qualifying?.invalid && car.qualifying?.time
  if (flying) laps.push(flying)
  return laps
}

export function lapReporter(changed = () => {}, now = Date.now) {
  const best = readJson(BEST)
  const pending = readJson(PENDING)
  const outcome = {}
  const sending = {}
  const refused = new Set()
  const save = () => {
    write(BEST, JSON.stringify(best))
    write(PENDING, Object.keys(pending).length ? JSON.stringify(pending) : null)
  }
  function waiting(board) {
    const lap = pending[board]
    if (!lap || lap.week !== weekStart(now())) return null
    return lap
  }

  async function send(board) {
    const lap = waiting(board)
    if (!lap || sending[board]) return
    const { ms, gearbox, input } = lap
    const token = secret(true)
    const nickname = loadName()
    if (!token || !nickname) {
      outcome[board] = { state: token ? 'needs-name' : 'storage', ms }
      return changed(board)
    }
    sending[board] = true
    outcome[board] = { state: 'sending', ms }
    changed(board)
    let result
    try {
      result = await call('/api/leaderboard/laps', {
        token,
        body: { board, ms, gearbox, input, invalid: false, nickname },
      })
    } catch {
      result = { status: 0 }
    }
    sending[board] = false
    const { status, json } = result
    if (status === 200 && json?.week?.best) {
      best[board] = { week: lap.week, ms: json.week.best }
      if (pending[board]?.week === lap.week && pending[board].ms >= json.week.best) delete pending[board]
      outcome[board] = { state: 'ranked', ms, result: json }
    } else if (status === 422 && json?.error === 'nickname') {
      // Keep the lap. Never clear the game-wide name or retry in a loop.
      outcome[board] = { state: 'needs-name', ms }
    } else if (status === 422) {
      refused.add(board + ms)
      if (pending[board] === lap) delete pending[board]
      outcome[board] = { state: 'rejected', ms, error: json?.error }
    } else outcome[board] = { state: 'offline', ms }
    save()
    changed(board)
    // A newer best may have arrived while this lap was in flight.
    if (pending[board] && pending[board] !== lap) await send(board)
  }

  return {
    offer(board, seconds, { manual, input }) {
      const ms = Math.round(seconds * 1000)
      const week = weekStart(now())
      if (!Number.isSafeInteger(ms) || ms <= 0 || refused.has(board + ms)) return
      if (best[board]?.week === week && ms >= best[board].ms) return
      if (ms >= (waiting(board)?.ms ?? Infinity)) return
      pending[board] = { ms, gearbox: manual ? 'manual' : 'automatic', input, week }
      save()
      void send(board)
    },
    outcome: (board) => outcome[board] ?? null,
    begin() {
      for (const board of Object.keys(outcome)) if (!sending[board]) delete outcome[board]
    },
    retry() {
      return Promise.all(Object.keys(pending).map(send))
    },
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
