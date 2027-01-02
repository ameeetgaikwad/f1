import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { LENGTH } from '../../src/circuit/track.js'
import { pitStation } from '../../src/circuit/pitlane.js'
import { controlHistory, present, raceView } from '../../src/net/prediction.js'
import { raceLink } from '../../src/net/race-link.js'
import {
  inputFields,
  packChanges,
  snapshotChanges,
  snapshotReader,
  unpackChanges,
} from '../../src/net/snapshot-delta.js'
import { DT, play, race } from '../../src/race/race.js'
import { entry, grid, gridSize } from '../../src/race/roster.js'
import { startingInput } from '../../src/race/start.js'
import { driverInput } from '../support/driver.js'
import { pitInput } from '../support/pit-input.js'

const rounded = (key, v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v)
const json = (snapshot) => JSON.stringify(snapshot, rounded)
// Text compares every field and its order. Only the input fields may move.
const fields = (packet) =>
  JSON.stringify({
    ...packet,
    cars: packet.cars.map(({ inputId, heldFor, ...car }) => ({ ...car, inputId, heldFor })),
  })
const same = (packet, text) => assert.equal(fields(packet), fields(JSON.parse(text)))
function freeze(value) {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze)
  return value
}

test('packed changes keep every list exactly, including large, broken and non-numeric values', () => {
  const list = [0, 1, 63, -1, 64, 64, 200, -8192, 20000, 2147483647 * 10000, 0, -(2 ** 50), 1, 2 ** 51]
  list.push(0, 0.1234, 3, 'Lucía 🏁', 127, null, 0, true, 1, 1e300, 0, 0, 9, '')
  assert.deepEqual(unpackChanges(packChanges(list)), list)
  assert.deepEqual(unpackChanges(packChanges([])), [])
  assert.equal(packChanges([5, 12, 5, -12]).length, 4)
})

test('input fields come and go without a full snapshot, and other fields still need one', () => {
  const changes = snapshotChanges(inputFields)
  const read = snapshotReader()
  assert.equal(read(packChanges([0, 1]).buffer), undefined)
  const shapes = [
    [{ type: 'race', cars: [{ s: 1 }, { s: 2, inputId: 7, heldFor: 1 }] }, false],
    [{ type: 'race', cars: [{ s: 1, inputId: 9, heldFor: 2 }, { s: 2 }] }, true],
    [{ type: 'race', cars: [{ s: 3 }, { s: 2 }] }, true],
    [{ type: 'race', cars: [{ s: 3 }, { s: 2, absent: true }] }, false],
    [{ type: 'race', cars: [{ s: 3 }, { s: 2, inputId: 1, heldFor: 3, absent: true }] }, true],
  ]
  for (const [shape, small] of shapes) {
    const list = changes(shape)
    assert.equal(Boolean(list), small)
    assert.deepEqual(read(list ? packChanges(list).buffer : json(shape)), shape)
  }
})

test('nothing sent during the red lights tells how long the last one holds', () => {
  const packets = []
  for (let hold = 0; hold < 30; hold++) {
    const state = race(grid([entry('a', {})], true), 1)
    const changes = snapshotChanges(inputFields)
    for (const key of Object.getOwnPropertySymbols(state)) state[key] = hold * 3
    for (const car of state.cars) car.id = String(car.i)
    while (state.tick < -1) play(state, {})
    changes({ type: 'race', ...state })
    packets.push(Buffer.from(packChanges(changes({ type: 'race', ...state }))).toString('hex'))
  }
  assert.equal(new Set(packets).size, 1)
})

test('eight drivers decode every phase of a weekend exactly', (t) => {
  const players = []
  for (let i = 0; i < gridSize; i++)
    players.push(entry('seat-' + i, { driver: i * 2, setup: i % 3, manual: i % 2 === 0 }, players))
  const state = race(grid(players, true), 1, { qualifying: true, difficulty: 'intermediate' })
  const changes = snapshotChanges(inputFields)
  const read = snapshotReader()
  const history = controlHistory()
  const controls = {}
  const seen = {}
  let frame = 0
  let phase
  let full = 0
  let sent = 0
  let bytes = 0
  let plain = 0
  let view
  function packet(required) {
    const snapshot = { type: 'race', host: 'seat-0', frame, ...state }
    const text = json(snapshot)
    const list = changes(snapshot)
    const small = list && !required && packChanges(list)
    const received = read(small ? small.buffer : text)
    same(received, text)
    sent++
    plain += text.length
    bytes += small ? small.length : text.length
    if (!small) full++
    seen[state.phase] = true
    for (const car of state.cars)
      for (const key of ['inPits', 'pitService', 'wrecked', 'repair', 'ghost', 'finish', 'validLap'])
        if (car[key]) seen[key] = true
    if (state.cars.some((car) => car.damage.some(Boolean))) seen.damage = true
    // The next changes build on this packet, so the screen must not edit it.
    if (sent > 1500 && view?.phase === state.phase) return
    freeze(received)
    if (view?.phase !== state.phase) view = raceView(received)
    const local = view.cars.find((car) => car.id === 'seat-0')
    present(view, local, received, history, frame * 16 + 20, frame * 16, DT, { steer: 0, gas: 1, brake: 0 })
  }
  packet(true)
  while (!state.done && frame < 60 * 600) {
    phase = state.phase
    for (const car of state.cars) {
      // Every driver loses touch now and then, and the server drops their input.
      if (car.bot || car.finish || (frame + car.i * 50) % 400 > 380) {
        delete controls[car.id]
        continue
      }
      const station = pitStation(car.s)
      const racing = state.phase === 'race' && car.start === 'away'
      let input
      if (car.start !== 'away')
        input = { steer: 0, gas: +(state.tick > 0), brake: 0, clutch: state.tick <= 0 }
      else if (racing && car.lap === 1 && car.i % 3 === 1 && station > -640 && station < 0)
        input = pitInput(car)
      else if (
        racing &&
        car.lap === 1 &&
        car.i % 3 === 0 &&
        car.s % LENGTH > 300 &&
        !car.damage.some(Boolean)
      )
        input = { steer: 1, gas: 1, brake: 0 }
      else input = driverInput(car, state.cars, DT, 'intermediate')
      input.reset = car.wrecked && !car.repair
      controls[car.id] = { ...input, inputId: 1 + (frame >> 1), at: frame }
      startingInput(car, controls[car.id])
    }
    play(state, controls)
    for (const car of state.cars) {
      if (controls[car.id]) Object.assign(car, { inputId: 1 + (frame >> 1), heldFor: 1 + (frame % 2) })
      else for (const key of inputFields) delete car[key]
    }
    const required = state.phase !== phase || state.done
    if (++frame % 3 === 0 || required) packet(required)
  }
  assert.ok(state.done)
  assert.deepEqual(
    [
      'qualifying',
      'lineup',
      'race',
      'inPits',
      'pitService',
      'damage',
      'wrecked',
      'repair',
      'ghost',
      'finish',
    ].filter((key) => !seen[key]),
    [],
  )
  t.diagnostic(`${sent} snapshots, ${full} in full, ${plain} -> ${bytes} bytes`)
  assert.ok(full < 40)
  assert.ok(bytes * 12 < plain)
})

async function server(t) {
  const child = spawn(process.execPath, ['--import', './tests/support/slow-reader.mjs', 'server.js'], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    env: { ...process.env, PORT: '0', NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  })
  const original = globalThis.WebSocket
  const sockets = []
  const links = []
  globalThis.WebSocket = class extends WebSocket {
    constructor(url) {
      super(url)
      sockets.push(this)
    }
  }
  t.after(async () => {
    for (const link of links) link.close()
    globalThis.WebSocket = original
    for (const ws of sockets) ws.terminate()
    const done = once(child, 'exit')
    child.kill()
    await done
  })
  const [ready] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const url = `ws://127.0.0.1:${/listening on (\d+)/.exec(ready)[1]}/race`
  // small: the frames that arrived as changes. got: what the page sees.
  async function seat(message, old) {
    const peer = { got: [], small: new Set(), lost: [], returns: 0 }
    const add = (packet, returned) => {
      if (packet.type === 'lobby') peer.lobby = packet
      if (packet.type !== 'race') return
      peer.got.push(packet)
      if (returned) peer.returns++
      if (peer.binary) peer.small.add(packet.frame)
    }
    if (old) {
      const ws = new globalThis.WebSocket(url)
      ws.on('message', (data) => add(JSON.parse(data)))
      await once(ws, 'open')
      peer.send = (m) => ws.send(JSON.stringify(m))
      peer.send(message)
    } else {
      peer.link = raceLink(url, message, { receive: add, interrupted() {}, lost: (m) => peer.lost.push(m) })
      links.push(peer.link)
      peer.send = (m) => peer.link.send(JSON.stringify(m))
      peer.watch = () => {
        peer.ws = sockets.at(-1)
        peer.ws.prependListener('message', (data, binary) => (peer.binary = binary))
      }
      peer.watch()
    }
    await until(() => peer.lobby)
    return peer
  }
  return { seat, slow: (name) => child.send(name), sockets }
}
async function until(ready, ms = 5000) {
  const end = performance.now() + ms
  while (!ready()) {
    assert.ok(performance.now() < end, 'Timed out waiting for the room')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

test(
  'old and new pages agree on every frame through silence, a slow link, a resume and a new host',
  { timeout: 25000 },
  async (t) => {
    const { seat, slow, sockets } = await server(t)
    const host = await seat({ type: 'create', name: 'Maya', driver: 0 })
    const join = { type: 'join', code: host.lobby.code }
    const old = await seat({ ...join, name: 'Tom', driver: 2 }, true)
    const third = await seat({ ...join, name: 'Priya', driver: 4 })
    const news = [host, third]
    host.send({ type: 'start' })
    await until(() => [host, old, third].every((peer) => peer.got.length))
    for (const { got, small } of news) assert.ok(!small.has(got[0].frame))
    let id = 0
    let silent = false
    const pedals = setInterval(() => {
      id++
      for (const peer of [host, old, third])
        if (!silent || peer !== third)
          peer.send({ type: 'input', phase: 'race', gas: 1, clutch: true, inputId: id })
    }, 33)
    t.after(() => clearInterval(pedals))
    const reach = (peer, frame) => until(() => peer.got.at(-1).frame >= frame)
    const acknowledged = (peer) => 'inputId' in peer.got.at(-1).cars[2]
    await until(() => news.every(acknowledged))
    // Silence removes an input after 45 frames. Nobody needs a full snapshot for it.
    const before = host.got.at(-1).frame
    silent = true
    await until(() => news.every((peer) => !acknowledged(peer)))
    silent = false
    await until(() => news.every(acknowledged))
    const after = host.got.at(-1).frame
    for (const { frame } of host.got) if (frame >= before && frame <= after) assert.ok(host.small.has(frame))

    // A page that misses broadcasts starts again from one full snapshot.
    slow('Priya')
    const missed = third.got.at(-1).frame
    await reach(host, missed + 30)
    slow('')
    await until(() => third.got.at(-1).frame > missed + 20)
    await reach(third, third.got.at(-1).frame + 9)
    const gap = third.got.findIndex(({ frame }, i) => i && frame - third.got[i - 1].frame > 9)
    assert.ok(gap > 0)
    assert.ok(!third.small.has(third.got[gap].frame))
    assert.ok(third.small.has(third.got[gap + 1].frame) && third.small.has(third.got[gap + 2].frame))
    assert.ok(host.small.has(third.got[gap].frame))

    // Lose the connection, come back on a new one and carry on with changes.
    const connections = sockets.length
    third.ws.terminate()
    await until(() => sockets.length > connections)
    third.watch()
    await until(() => third.returns === 1)
    const back = third.got.at(-1).frame
    await reach(third, back + 30)
    await reach(host, back + 30)
    assert.ok(!third.got.at(-1).cars[2].bot)
    assert.ok([6, 12].every((n) => third.small.has(third.got.at(-n / 3).frame)))

    // The host leaves. Everyone else gets the new host in full.
    host.link.close()
    await until(() => third.got.at(-1).host === old.lobby.you)
    const change = third.got.find((m) => m.host === old.lobby.you)
    assert.ok(!third.small.has(change.frame) || third.got.filter((m) => m.frame === change.frame).length > 1)
    await reach(third, change.frame + 30)
    await reach(old, change.frame + 30)

    // Seat changes repeat a frame, so compare each page with all its versions.
    const sent = new Map()
    for (const packet of old.got) {
      if (!sent.has(packet.frame)) sent.set(packet.frame, new Set())
      sent.get(packet.frame).add(fields(packet))
    }
    for (const peer of news) {
      assert.ok(peer.small.size > peer.got.length * 0.8, `${peer.small.size} of ${peer.got.length}`)
      // The last frame may still be on its way to the old page.
      for (const packet of peer.got.filter(({ frame }) => frame <= old.got.at(-1).frame))
        assert.ok(sent.get(packet.frame)?.has(fields(packet)), 'frame ' + packet.frame)
    }
    assert.deepEqual([...host.lost, ...third.lost], [])
  },
)
