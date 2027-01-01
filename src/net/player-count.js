// Avoid sending the invite URL or any player details. With storage disabled,
// skip the report instead of creating a new identity on every visit.
function browserId() {
  const key = 'rgp1-player-id'
  let id = localStorage.getItem(key)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(key, id)
  }
  return id
}

const options = {
  method: 'POST',
  credentials: 'omit',
  referrerPolicy: 'no-referrer',
  mode: 'same-origin',
  keepalive: true,
}

const DAY = 86400000
const IST = 330 * 60000

// Reloads and tabs share a random daily visit ID. It is independent of the
// persistent player ID, which is still only created when someone drives.
function visitId() {
  const key = 'rgp1-visit'
  const day = String(Math.floor((Date.now() + IST) / DAY))
  const [savedDay, savedId] = (localStorage.getItem(key) || '').split(':')
  if (savedDay === day && savedId) return savedId
  const id = crypto.randomUUID()
  localStorage.setItem(key, day + ':' + id)
  return id
}

async function reportVisit() {
  let id
  try {
    id = navigator.locks ? await navigator.locks.request('rgp1-visit', visitId) : visitId()
  } catch {} // Keep counting page loads even when storage is disabled.
  try {
    const headers = id ? { 'X-Visit-Id': id } : {}
    const response = await fetch('/api/visit', { ...options, headers })
    if (response.status === 204) return id
  } catch {}
}

// 1 is driving, 2 a race start and 3 this driver's own finish, never a substitute's.
export function playStep(phase, car) {
  const finished = car.finish && !(car.resultBot ?? car.bot)
  return phase === 'race' ? (finished ? 3 : 2) : 1
}

// Queue milestones behind the visit, never behind gameplay. Keep the ID of
// the original page load so a tab left open overnight cannot join a new day.
export function trackPlay() {
  let pending = reportVisit()
  let highest = 0
  return (phase, car) => {
    const step = playStep(phase, car)
    if (step <= highest) return
    highest = step
    pending = pending.then(async (id) => {
      if (!id) return
      const headers = { 'X-Visit-Id': id, 'X-Play-Step': ['drive', 'race', 'finish'][step - 1] }
      try {
        await fetch('/api/funnel', { ...options, headers })
      } catch {}
      return id
    })
  }
}

const untilMidnight = (time) => DAY - ((time + IST) % DAY)
let nextMidnight = 0
let reported = false

// A continuous drive can cross midnight. A failed request can retry at the
// next start, never in a loop on each frame. The server assigns the actual day.
export function checkPlayerDay() {
  if (Date.now() >= nextMidnight) void reportPlayer()
}

export async function reportPlayer() {
  const now = Date.now()
  if (reported && now < nextMidnight) return
  const midnight = now + untilMidnight(now)
  nextMidnight = midnight
  reported = true
  try {
    // Serialize first visits across tabs where Web Locks are available.
    const id = navigator.locks ? await navigator.locks.request('rgp1-player-id', browserId) : browserId()
    const response = await fetch('/api/played', { ...options, headers: { 'X-Player-Id': id } })
    if (nextMidnight !== midnight) return
    reported = response.status === 204
    // Schedule from the server's clock so a fast device can't report tomorrow
    // while the server is still counting today. Fall back to the device clock.
    const serverTime = Date.parse(response.headers.get('Date'))
    if (reported && Number.isFinite(serverTime)) nextMidnight = Date.now() + untilMidnight(serverTime)
  } catch {
    if (nextMidnight === midnight) reported = false
  }
}
