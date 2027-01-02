import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { closeIdle } from '../../server/idle-rooms.js'
import { idleClose, idleMessage } from '../../src/net/room-idle.js'
import { raceLink } from '../../src/net/race-link.js'
import { trackdayLink } from '../../src/trackday/link.js'

const half = 30 * 60000
const game = {
  '/race': { create: { type: 'create', driver: 1, name: 'Host' }, join: { type: 'join', driver: 2 } },
  '/trackday/race': { create: { type: 'create', carId: 'i20' }, join: { type: 'join', carId: 'vitara' } },
}

test('only a lobby or a finished race left alone for 30 minutes closes', () => {
  const room = (activeAt, state = null) => {
    const closed = []
    return { activeAt, state, closed, sockets: [1, 2].map(() => ({ close: (code) => closed.push(code) })) }
  }
  const lobby = room(0)
  const fresh = room(1)
  const results = room(0, { done: true })
  const racing = room(0, { done: false })
  const rooms = new Map([lobby, fresh, results, racing].map((r, i) => [i, r]))
  closeIdle(rooms, half)
  assert.deepEqual(lobby.closed, [idleClose, idleClose])
  assert.deepEqual(results.closed, [idleClose, idleClose])
  assert.deepEqual([fresh.closed, racing.closed], [[], []])
  // A long race starts its results screen with the full half hour.
  racing.state.done = true
  closeIdle(rooms, half * 2 - 1)
  assert.deepEqual(racing.closed, [])
  closeIdle(rooms, half * 2)
  assert.equal(racing.closed.length, 2)
})

async function server(t) {
  const dir = await mkdtemp(join(tmpdir(), 'idle-'))
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../server.js', import.meta.url))], {
    env: { ...process.env, PORT: '0', NODE_ENV: 'production', PLAYER_DATA_DIR: dir, ROOM_IDLE_MS: '1200' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(async () => {
    const done = once(child, 'exit')
    child.kill()
    await done
    await rm(dir, { recursive: true, force: true })
  })
  const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  return 'ws://127.0.0.1:' + /listening on (\d+)/.exec(line)[1]
}

async function connect(t, url) {
  const ws = new WebSocket(url)
  const messages = []
  ws.on('message', (raw) => messages.push(JSON.parse(raw)))
  t.after(() => ws.terminate())
  await once(ws, 'open')
  return {
    ws,
    messages,
    send: (m) => ws.send(JSON.stringify(m)),
    async next(type) {
      for (let i = 0; i < 300; i++) {
        const at = messages.findIndex((m) => m.type === type)
        if (at >= 0) return messages.splice(0, at + 1).at(-1)
        await wait(10)
      }
      assert.fail('No ' + type)
    },
  }
}

for (const [path, { create, join: entry }] of Object.entries(game)) {
  test(path + ' frees an abandoned lobby, but not one in use or racing', { timeout: 20000 }, async (t) => {
    const url = (await server(t)) + path
    const [idle, busy, racing] = await Promise.all([1, 2, 3].map(() => connect(t, url)))
    for (const host of [idle, busy, racing]) host.send(create)
    const { code } = await idle.next('lobby')
    await Promise.all([busy.next('lobby'), racing.next('lobby')])
    racing.send({ type: 'start' })
    await racing.next('race')
    const closed = once(idle.ws, 'close')
    const keep = setInterval(() => busy.send({ type: 'settings', laps: 3, difficulty: 'hard' }), 200)
    t.after(() => clearInterval(keep))
    assert.equal((await closed)[0], idleClose)
    await wait(600)
    assert.equal(busy.ws.readyState, WebSocket.OPEN)
    assert.equal(racing.ws.readyState, WebSocket.OPEN)
    const late = await connect(t, url)
    late.send({ ...entry, code })
    assert.match((await late.next('error')).message, /Room not found/)
  })
}

test('both games tell a returning player why the room closed', (t) => {
  const original = globalThis.WebSocket
  const sockets = []
  globalThis.WebSocket = class {
    readyState = 1
    constructor() {
      sockets.push(this)
    }
    send() {}
    close() {}
  }
  globalThis.location = new URL('http://localhost/')
  t.after(() => {
    globalThis.WebSocket = original
    delete globalThis.location
  })
  const lost = []
  const receive = () => {}
  raceLink('ws://localhost/race', {}, { receive, interrupted: receive, lost: (m) => lost.push(m) })
  trackdayLink({ type: 'create' }, { receive, lost: (m) => lost.push(m) })
  for (const ws of sockets) ws.onclose({ code: idleClose })
  assert.deepEqual(lost, [idleMessage, idleMessage])
  assert.equal(sockets.length, 2)
})
