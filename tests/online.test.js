import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'

async function testServer(t) {
  const listener = createServer()
  listener.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const { port } = listener.address()
  await new Promise((resolve) => listener.close(resolve))
  const child = spawn(process.execPath, ['server.js'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
  })
  await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const addr = '127.0.0.1:' + port
  assert.equal(await (await fetch('http://' + addr + '/health')).text(), 'ok')
  return 'ws://' + addr + '/race'
}

async function connect(t, url, perMessageDeflate = true) {
  const ws = new WebSocket(url, { perMessageDeflate })
  const queue = []
  ws.on('message', (raw) => queue.push(JSON.parse(raw)))
  t.after(() => ws.terminate())
  await once(ws, 'open', { signal: AbortSignal.timeout(1500) })
  assert.equal(ws.extensions, perMessageDeflate ? 'permessage-deflate' : '')
  return {
    send(type, fields = {}) {
      ws.send(JSON.stringify({ type, ...fields }))
    },
    async next(type) {
      if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(1500) })
      const msg = queue.shift()
      assert.equal(msg.type, type, JSON.stringify(msg))
      return msg
    },
    async leave() {
      const closed = once(ws, 'close')
      ws.close()
      await closed
    },
  }
}

test(
  'private race handles driver conflicts, host transfer, shared controls and room cleanup',
  { timeout: 17500 },
  async (t) => {
    const url = await testServer(t)
    // The new host negotiates compression, while the guest uses plain
    // messages. Compare every snapshot across both connections.
    const [owner, host, guest] = await Promise.all([connect(t, url), connect(t, url), connect(t, url, false)])
    owner.send('create', { driver: 2 })
    const { code } = await owner.next('lobby')
    assert.match(code, /^[A-Z2-9]{5}$/)
    host.send('join', { code: code.toLowerCase(), driver: 4, setup: 1, bias: 58, manual: true })
    const joined = await host.next('lobby')
    assert.deepEqual((await owner.next('lobby')).players, joined.players)
    host.send('choose', { driver: 2 })
    assert.match((await host.next('error')).message, /already/)
    await owner.leave()
    const migrated = await host.next('lobby')
    assert.equal(migrated.players[0].id, joined.you)
    assert.equal(migrated.players[0].driver, 4)
    host.send('settings', { laps: 3, fill: false })
    const setup = await host.next('lobby')
    assert.equal(setup.laps, 3)
    assert.equal(setup.fill, false)
    host.send('start')
    assert.match((await host.next('error')).message, /Invite/)

    guest.send('join', { code, driver: 6, setup: 2, bias: 202, manual: 1 })
    const pair = await guest.next('lobby')
    assert.deepEqual((await host.next('lobby')).players, pair.players)
    assert.notEqual(joined.you, pair.you)
    guest.send('start')
    guest.send('ping', { t: 123 })
    assert.equal((await guest.next('pong')).t, 123)
    host.send('start')
    const initial = await host.next('race')
    assert.deepEqual(await guest.next('race'), initial)
    assert.ok(initial.tick < 0)
    assert.deepEqual(
      initial.cars.map((c) => [c.id, c.setup, c.v, c.bias]),
      [
        [joined.you, 1, 0, 58],
        [pair.you, 2, 0, 56.3],
      ],
    )

    const late = await connect(t, url)
    late.send('join', { code })
    assert.match((await late.next('error')).message, /started/)
    assert.equal(initial.cars[0].manual, true)
    assert.equal(initial.cars[1].manual, false)
    let shifted = false
    let state = initial
    while (state.tick < 55) {
      if (state.tick >= -90) {
        if (state.tick >= 23 && !shifted) {
          host.send('input', { gas: 1, shift: 1 })
          shifted = true
        }
        host.send('input', {
          gas: 1,
          clutch: state.tick < 0,
          penalty: 5,
          bias: 54.5,
          gear: 8,
          shift: 3,
          inputId: 54,
          heldFor: 455,
        })
        guest.send('input', {
          gas: state.tick >= 0 && state.tick < 6 ? 0 : 0.55,
          steer: 0.2,
          penalty: 0,
          start: 'away',
        })
      }
      state = await host.next('race')
      assert.deepEqual(await guest.next('race'), state)
      if (state.tick <= 0)
        assert.deepEqual(
          state.cars.map((c) => c.s),
          initial.cars.map((c) => c.s),
        )
    }
    const [a, b] = state.cars
    assert.equal(a.penalty, 0)
    assert.equal(a.bias, 58)
    assert.equal(a.gear, 2)
    assert.equal(b.gear, 1)
    assert.equal(a.inputId, 54)
    assert.ok(a.heldFor > 0 && a.heldFor < 10)
    assert.equal(b.penalty, 5)
    assert.ok(a.v > b.v && b.v > 0)
    assert.ok(a.s > initial.cars[0].s && b.s > initial.cars[1].s)
    assert.ok(b.d > initial.cars[1].d)
    await host.leave()
    while (!state.cars[0].bot) state = await guest.next('race')
    assert.equal(state.cars[0].manual, false)
    assert.equal(state.cars[1].bot, false)
    await guest.leave()
    late.send('join', { code })
    assert.match((await late.next('error')).message, /not found/)
  },
)
