// Totals only: no player id, invite URL or referrer. The server counts
// online races itself, so call this only for local driving.
export function reportRace(kind) {
  fetch('/api/raced', {
    method: 'POST',
    headers: { 'X-Race': kind },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    mode: 'same-origin',
    keepalive: true,
  }).catch(() => {})
}
