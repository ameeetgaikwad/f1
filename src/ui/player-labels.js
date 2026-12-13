import { drivers, gridSize } from '../race/roster.js'

export function roomStatus({ players, fill, qualifying, you }) {
  const count = players.length
  const ai = fill ? gridSize - count : 0
  const connected = count + (count === 1 ? ' player' : ' players') + ' connected'
  let hint
  if (players[0].id !== you)
    hint = 'Waiting for the host to start ' + (qualifying ? 'qualifying.' : 'the race.')
  else if (count > 1) hint = 'Start when everyone you invited is listed here.'
  else if (fill) hint = 'Share the invite and wait for a friend to appear here, or start now with AI.'
  else hint = 'Share the invite. A second player must join before you can start with AI off.'
  return { connected, ai, hint }
}

// Compare the server's connected seats, even while the garage is open.
// A saved setup or a change of driver keeps the same seat.
export function roomChange(before, after) {
  const changes = []
  let driverChanged = false
  for (const p of before.players) {
    const current = after.players.find((q) => q.id === p.id)
    if (!current) changes.push(drivers[p.driver].name + ' left')
    else if (current.driver !== p.driver) driverChanged = true
  }
  for (const p of after.players)
    if (!before.players.some((q) => q.id === p.id)) changes.push(drivers[p.driver].name + ' joined')
  if (before.players[0].id !== after.players[0].id && after.players[0].id === after.you)
    changes.push('You’re now host')
  return { notice: changes.join(' · '), driverChanged }
}

// The lobby identifies human seats. Current control comes from the car,
// independent of its grid slot, host privileges or selected driver.
export function driverLabel(car, me, players) {
  const mine = car.id === me.id
  if (car.absent) return 'Player · Offline'
  if (car.resultBot ?? car.bot) {
    if (mine) return 'You · AI sub'
    return players?.some((p) => p.id === car.id) ? 'AI sub' : 'AI'
  }
  return mine ? 'You' : 'Player'
}

// Try either side of the marker, then nearby lanes above and below.
// Fixed row spacing keeps all seven tags legible even on the starting grid.
export function placeTags(markers, [[left, right], [top, bottom]]) {
  const placed = []
  for (const marker of markers) {
    if (!marker.rival) continue
    const { x, y } = marker
    let best
    for (const u of [x + 30, x - 30]) {
      if (u < left + 20 || u > right - 20) continue
      for (let v = top + 10; v < bottom - 9; v += 19) {
        if (placed.some((p) => Math.abs(p.u - u) < 41 && p.v === v)) continue
        const covered = markers.some((m) => Math.abs(m.x - u) < 28 && Math.abs(m.y - v) < 17)
        const cost = Math.abs(y - v) + (covered ? 100 : 0)
        if (!best || cost < best.cost) best = { u, v, cost }
      }
    }
    placed.push({ ...marker, ...best })
  }
  return placed
}
