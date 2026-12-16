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

export async function reportVisit() {
  try {
    await fetch('/api/visit', options)
  } catch {}
}

const DAY = 86400000
const IST = 330 * 60000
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
  const midnight = (Math.floor((now + IST) / DAY) + 1) * DAY - IST
  nextMidnight = midnight
  reported = true
  try {
    // Serialize first visits across tabs where Web Locks are available.
    const id = navigator.locks ? await navigator.locks.request('rgp1-player-id', browserId) : browserId()
    const response = await fetch('/api/played', { ...options, headers: { 'X-Player-Id': id } })
    if (nextMidnight === midnight) reported = response.status === 204
  } catch {
    if (nextMidnight === midnight) reported = false
  }
}
