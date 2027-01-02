import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocket } from 'ws'
import { createTrackdayServer } from '../../server/trackday.js'
import { LENGTH } from '../../src/circuit/track.js'
import { FAST_LANE, PIT_IN } from '../../src/circuit/pitlane.js'
import { applyChanges, snapshotChanges } from '../../src/net/snapshot-delta.js'
import { race, play, classify } from '../../src/trackday/race.js'
import { trackdayLink } from '../../src/trackday/link.js'
import { driver } from '../support/trackday-driver.js'

const round = (key, v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v)
// Text also compares the field order and ignores the sign of zero, as JSON does.
const rounded = (snapshot) => JSON.stringify(snapshot, round)
const copy = (value) => JSON.parse(JSON.stringify(value))

test('changes carry numbers, text, flags and nested values, and never touch the previous snapshot', () => {
  const changes = snapshotChanges()
  const first = { frame: 3, host: 'a', cars: [{ s: -0.123456, v: 1e5, off: false, lap: null, hit: [1, 2] }] }
  assert.equal(changes(first), null)
  assert.deepEqual(changes(copy(first)), [])
  const next = { frame: 6, host: 'b', cars: [{ s: 0.00004, v: 1e5, off: true, lap: 0.5, hit: [1, NaN] }] }
  const sent = copy(changes(next))
  assert.deepEqual(sent, [0, 30000, 0, 'b', 0, 1235, 1, true, 0, 0.5, 1, null])
  const before = copy(first)
  const after = applyChanges(before, sent)
  assert.equal(rounded(after), rounded(next))
  assert.deepEqual(before, copy(first))
  // A number can also replace text, an empty value or another kind of value.
  const last = { frame: 6, host: 7, cars: [{ s: 'x', v: null, off: 0, lap: true, hit: [0, -3] }] }
  assert.equal(rounded(applyChanges(after, copy(changes(last)))), rounded(last))
})

test('new, missing, reordered and regrouped fields need a full snapshot, then changes resume', () => {
  const changes = snapshotChanges()
  const shapes = [
    { a: 1, b: { c: 2 }, d: [3] },
    { a: 1, b: { c: 2 }, d: [3, 4] },
    { a: 1, b: { c: 2 }, d: [3] },
    { a: 1, b: { c: 2, d: [3] } },
    { a: 1, b: null, d: [3] },
    { a: 1, d: [3], b: null },
    { a: 1, d: [3] },
    { d: [3] },
    { d: [3], e: 1 },
  ]
  for (const shape of shapes) {
    assert.equal(changes(shape), null, JSON.stringify(shape))
    assert.deepEqual(changes(copy(shape)), [])
  }
  assert.deepEqual(changes({ d: [3], e: 1, gone: undefined }), [])
})

const phases = ['wrecked', 'repair', 'ghost', 'inPits', 'pitService', 'finish', 'dnf', 'headlights']
for (const count of [2, 4, 8]) {
  test(
    count + ' cars decode exactly from the grid through a crash, pit stop, departure and the flag',
    (t) => {
      const ids = ['i20', 'vitara', 'venue', 'xcent']
      const state = race(
        Array.from({ length: count }, (_, i) => ({ id: 'seat-' + i, carId: ids[i % 4], name: 'Driver' })),
        { laps: 3, difficulty: 'hard' },
      )
      const controls = {}
      const changes = snapshotChanges()
      const seen = new Set()
      let frame = 0
      let received
      let full = 0
      let sent = 0
      let bytes = 0
      let plain = 0
      function packet() {
        const snapshot = { type: 'race', host: state.cars[0].id, frame, ...state }
        const text = JSON.stringify(snapshot)
        const list = changes(snapshot)
        sent++
        plain += text.length
        if (list) {
          const delta = JSON.stringify(list)
          bytes += delta.length
          received = applyChanges(received, JSON.parse(delta))
        } else {
          full++
          bytes += text.length
          received = JSON.parse(text)
        }
        assert.equal(rounded(received), rounded(snapshot))
        for (const car of state.cars) for (const key of phases) if (car[key]) seen.add(key)
      }
      packet()
      const last = count - 1
      const wall = { s: 10, lap: 1, d: 11.9, v: 60, hdg: 0.7 }
      while (!state.done && frame < 60 * 120) {
        // Skip to the run to the flag, with the last car about to hit the wall a lap behind.
        if (state.tick === 60)
          for (const [i, car] of state.cars.entries())
            Object.assign(car, i < last ? { s: 3 * LENGTH - 300 - i * 15, lap: 3, v: 60 } : wall)
        const car = state.cars[last]
        for (const [i, { id }] of state.cars.entries())
          controls[id] = { ...driver(state.cars[i], (i % 4) * 2 - 3), headlights: state.tick > 90 }
        if (state.tick > 60 && !seen.has('ghost'))
          controls[car.id] = car.wrecked ? { reset: !car.repair } : { gas: 1 }
        if (seen.has('ghost') && !car.ghost && !seen.has('inPits'))
          Object.assign(car, { s: LENGTH + PIT_IN - 0.1, d: FAST_LANE, lap: 1, v: 20, hdg: 0, slip: 0 })
        // Leave during the stop, between two simulation steps.
        if (car.pitService && !car.dnf && seen.has('pitService')) {
          car.dnf = true
          classify(state)
          packet()
        }
        play(state, controls)
        if (++frame % 3 === 0 || state.done) packet()
      }
      assert.ok(state.done)
      for (const phase of phases) assert.ok(seen.has(phase), phase)
      t.diagnostic(`${sent} snapshots, ${full} in full, ${plain} -> ${bytes} bytes`)
      assert.ok(full < 30)
      assert.ok(bytes * 8 < plain)
    },
  )
}

// The production room and sockets on a wall clock that the test advances.
async function room(t) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  // Take over the 8 ms room clock. The other interval is the 20 s heartbeat.
  let tick
  const interval = t.mock.method(globalThis, 'setInterval', (run, ms) => {
    if (ms === 8) tick = run
    return { unref() {} }
  })
  const rooms = createTrackdayServer()
  interval.mock.restore()
  const http = createServer()
  http.on('upgrade', (req, socket, head) => {
    rooms.handleUpgrade(req, socket, head, (ws) => rooms.emit('connection', ws, req))
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const host = '127.0.0.1:' + http.address().port
  const original = globalThis.WebSocket
  const location = globalThis.location
  globalThis.location = { protocol: 'http:', host }
  t.after(() => {
    globalThis.WebSocket = original
    if (location) globalThis.location = location
    else delete globalThis.location
    for (const ws of rooms.clients) ws.terminate()
    rooms.close()
    http.close()
  })
  // raw: what the server sent. got: what the page sees.
  async function seat(message, old) {
    const raw = []
    const got = []
    let ws, send
    if (old) {
      ws = new WebSocket('ws://' + host + '/trackday/race')
      ws.on('message', (data) => got.push(JSON.parse(data)))
      send = (m) => ws.send(JSON.stringify(m))
      ws.on('open', () => send(message))
    } else {
      globalThis.WebSocket = class extends WebSocket {
        constructor(url) {
          super(url)
          ws = this
        }
      }
      send = trackdayLink(message, { receive: (m) => got.push(m), lost: () => got.push('lost') }).send
    }
    ws.on('message', (data) => raw.push(JSON.parse(data)))
    const known = rooms.clients.size
    await once(ws, 'message')
    return { ws, send, raw, got, server: [...rooms.clients][known - (rooms.clients.size === known)] }
  }
  let frame
  async function reach(peers, number) {
    for (const { ws, got } of peers)
      while (got.at(-1).frame !== number) await once(ws, 'message', { signal: AbortSignal.timeout(3000) })
  }
  return {
    seat,
    async start(peers) {
      peers[0].send({ type: 'start' })
      await reach(peers, (frame = 0))
    },
    async advance(peers) {
      now += 50
      tick()
      await reach(peers, (frame += 3))
    },
  }
}

const create = { type: 'create', carId: 'i20', name: 'Host' }
const small = (peer) => Array.isArray(peer.raw.at(-1))

test('old and new pages share a room from the grid to a departure', async (t) => {
  const { seat, start, advance } = await room(t)
  const host = await seat(create)
  const { code } = host.got[0]
  const guest = await seat({ type: 'join', code, carId: 'venue', name: 'Old page' }, true)
  const third = await seat({ type: 'join', code, carId: 'xcent', name: 'New page' })
  const peers = [host, guest, third]
  await start(peers)
  for (const peer of peers) assert.equal(peer.raw.at(-1).type, 'race')
  for (let i = 1; i <= 80; i++) {
    for (const peer of peers) peer.send({ type: 'input', gas: 1, steer: 0.02, brake: 0 })
    await advance(peers)
    // GO is always complete. Nothing else on the way there or after it is.
    const go = guest.got.at(-1).tick === 0
    assert.equal(small(host), !go)
    assert.equal(small(third), !go)
    assert.equal(small(guest), false)
    assert.deepEqual(host.got.at(-1), third.got.at(-1))
    assert.equal(rounded(host.got.at(-1)), rounded(guest.got.at(-1)))
    assert.equal(host.got.at(-1).frame, i * 3)
  }
  assert.ok(host.got.at(-1).cars.every((car) => car.v > 1))
  const left = [guest, third].map((peer) => once(peer.ws, 'message'))
  host.ws.terminate()
  await Promise.all(left)
  assert.equal(small(third), false)
  assert.equal(third.got.at(-1).host, guest.got[0].you)
  assert.ok(third.got.at(-1).cars[0].dnf)
  await advance([guest, third])
  assert.equal(small(third), true)
  assert.equal(rounded(third.got.at(-1)), rounded(guest.got.at(-1)))
})

test('a page that misses broadcasts gets one full snapshot, while the others stay on changes', async (t) => {
  const { seat, start, advance } = await room(t)
  const host = await seat(create)
  const slow = await seat({ type: 'join', code: host.got[0].code, carId: 'venue', name: 'Slow' })
  await start([host, slow])
  await advance([host, slow])
  assert.ok(small(host) && small(slow))
  let waiting = 65536
  Object.defineProperty(slow.server, 'bufferedAmount', { get: () => waiting })
  const before = slow.raw.length
  for (let i = 0; i < 5; i++) await advance([host])
  assert.equal(slow.raw.length, before)
  assert.ok(small(host))
  waiting = 0
  await advance([host, slow])
  assert.ok(small(host) && !small(slow))
  assert.equal(slow.got.at(-1).frame, 21)
  assert.equal(rounded(slow.got.at(-1)), rounded(host.got.at(-1)))
  await advance([host, slow])
  assert.ok(small(slow))
  assert.deepEqual(slow.got.at(-1), host.got.at(-1))
})
