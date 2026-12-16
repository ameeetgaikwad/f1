// Reports this browser's best valid lap on each difficulty. Nothing here may
// stop a race: every request is optional, nothing retries on a timer, and a
// failed lap waits on this device until the next lap or an explicit retry.
const TOKEN = 'rgp1-leaderboard-token'
const NICKNAME = 'rgp1-nickname'
const BEST = 'rgp1-board-best'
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
    return value && typeof value === 'object' ? value : {}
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

// The leaderboard's only source for the player's own name. Lane L8 owns
// driver names; when it ships this returns its getDriverName().
export const leaderboardName = () => read(NICKNAME)

export function lapReporter(changed = () => {}) {
  const best = readJson(BEST)
  const pending = readJson(PENDING)
  // This visit only: what happened to each board's latest lap.
  const outcome = {}
  const sending = {}
  const refused = new Set()
  const save = () => {
    write(BEST, JSON.stringify(best))
    write(PENDING, Object.keys(pending).length ? JSON.stringify(pending) : null)
  }
  // Interim, until lane L8's driver name: keep the name the server accepted.
  const remember = (name) => write(NICKNAME, name)

  async function send(board) {
    const lap = pending[board]
    if (!lap || sending[board]) return
    const token = secret(true)
    if (!token) {
      outcome[board] = { state: 'storage', ms: lap.ms }
      return changed(board)
    }
    sending[board] = true
    outcome[board] = { state: 'sending', ms: lap.ms }
    changed(board)
    let result
    try {
      const name = leaderboardName() ?? undefined
      result = await call('/api/leaderboard/laps', {
        token,
        body: { board, ...lap, invalid: false, nickname: name },
      })
    } catch {
      result = { status: 0 }
    }
    sending[board] = false
    const { status, json } = result
    if (status === 200 && json) {
      best[board] = json.best
      if (pending[board]?.ms >= json.best) delete pending[board]
      // Interim: adopt a name the server already holds for this browser.
      if (json.nickname && !leaderboardName()) remember(json.nickname)
      outcome[board] = { state: json.named ? 'ranked' : 'needs-name', ms: lap.ms, result: json }
    } else if (status === 422 && json?.error === 'nickname') {
      // A saved name the server no longer accepts: send the lap without it
      // and ask for a new one when the player is not driving.
      remember(null)
      return send(board)
    } else if (status === 422) {
      // Never resend a lap the rules refused.
      refused.add(board + lap.ms)
      if (pending[board]?.ms === lap.ms) delete pending[board]
      outcome[board] = { state: 'rejected', ms: lap.ms, error: json?.error }
    } else outcome[board] = { state: 'offline', ms: lap.ms }
    save()
    changed(board)
    // A faster lap arrived while this one was in flight.
    if (pending[board] && pending[board].ms < (best[board] ?? Infinity) && pending[board].ms !== lap.ms)
      send(board)
  }
  return {
    get nickname() {
      return leaderboardName()
    },
    // A valid lap in seconds. Only a time faster than this browser's best on
    // that board is sent. Cheap enough to call every frame.
    offer(board, seconds, { manual, input }) {
      const ms = Math.round(seconds * 1000)
      if (!(ms > 0) || ms >= (best[board] ?? Infinity) || ms >= (pending[board]?.ms ?? Infinity)) return
      if (refused.has(board + ms)) return
      pending[board] = { ms, gearbox: manual ? 'manual' : 'automatic', input }
      save()
      send(board)
    },
    outcome: (board) => outcome[board] ?? null,
    // Forget this visit's outcomes when a new session starts. Waiting laps stay.
    begin() {
      for (const board of Object.keys(outcome)) if (outcome[board].state !== 'sending') delete outcome[board]
    },
    // An explicit retry, once, for laps that could not be sent.
    retry() {
      for (const board of Object.keys(pending)) send(board)
    },
    async rename(value) {
      const token = secret(true)
      if (!token) return { reason: 'storage' }
      let result
      try {
        result = await call('/api/leaderboard/nickname', { token, body: { nickname: value } })
      } catch {
        return { reason: 'offline' }
      }
      if (result.status === 200 && result.json?.nickname) {
        remember(result.json.nickname)
        for (const board of Object.keys(outcome))
          if (outcome[board].state === 'needs-name') outcome[board] = { ...outcome[board], state: 'ranked' }
        this.retry()
        changed()
        return { ok: true, nickname: result.json.nickname }
      }
      return { reason: result.status === 422 ? result.json?.reason : 'offline' }
    },
    // One read for the in-game screen. null means unavailable.
    async board(board, period) {
      const token = secret(false)
      try {
        const { status, json } = await call(`/api/leaderboard?board=${board}&period=${period}`, { token })
        if (status !== 200 || !json) return null
        if ('nickname' in json) remember(json.nickname)
        return json
      } catch {
        return null
      }
    },
  }
}
