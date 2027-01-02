import { idleClose } from '../src/net/room-idle.js'

// An open tab keeps its connection alive for as long as the browser runs, so a
// forgotten lobby or results screen would otherwise hold its room for good.
const limit = Number(process.env.ROOM_IDLE_MS) || 30 * 60000

// A room is in use while it races. Otherwise the lobby stamps activeAt each
// time someone joins, leaves, or changes a seat or a setting.
export function closeIdle(rooms, now = performance.now()) {
  for (const room of rooms.values()) {
    if (room.state && !room.state.done) room.activeAt = now
    // Each closed socket leaves the usual way, and the last one drops the room.
    else if (now - room.activeAt >= limit) for (const ws of room.sockets) ws.close(idleClose)
  }
}

export function sweepIdle(rooms) {
  return setInterval(() => closeIdle(rooms), Math.min(20000, limit / 4)).unref()
}
