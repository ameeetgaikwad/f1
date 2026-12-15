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

let reported = false
export async function reportPlayer() {
  if (reported) return
  reported = true
  try {
    // Serialize first visits across tabs where Web Locks are available.
    const id = navigator.locks ? await navigator.locks.request('rgp1-player-id', browserId) : browserId()
    const response = await fetch('/api/played', {
      method: 'POST',
      headers: { 'X-Player-Id': id },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      mode: 'same-origin',
      keepalive: true,
    })
    reported = response.status === 204
  } catch {
    reported = false
  }
}
