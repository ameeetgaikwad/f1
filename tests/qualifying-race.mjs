// Two ordinary clients, no time acceleration or privileged commands.
// Enter controls at the snapshot rate and compare the full authoritative
// snapshots before and after changing the host's connection on the grid.
import { WebSocket } from 'ws'
import { once, on } from 'node:events'
import assert from 'node:assert/strict'
import { botInput, gearInfo } from '../src/sim.js'
import { lightCount } from '../src/start.js'
import { officialTime, order } from '../src/race.js'
import { LENGTH } from '../src/track.js'

const endpoint = new URL('/race', process.env.URL || 'http://localhost:5173')
endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
const sockets = []
const signal = AbortSignal.timeout(340000)

async function connect() {
  const ws = new WebSocket(endpoint, { perMessageDeflate: false })
  sockets.push(ws)
  const messages = on(ws, 'message', { signal, close: ['close'] })
  await once(ws, 'open', { signal })
  return {
    drop: () => ws.terminate(),
    send: (type, fields) => ws.send(JSON.stringify({ type, ...fields })),
    async next(type = 'race') {
      const packet = await messages.next()
      assert.ok(!packet.done, 'Socket closed early')
      const msg = JSON.parse(packet.value[0])
      assert.equal(msg.type, type)
      return msg
    },
  }
}
function drive(client, car, state) {
  const rivals = state.phase === 'qualifying' ? [] : state.cars.filter((c) => c !== car && !c.finish)
  const input = botInput(car, rivals, 0.05)
  const cautious = botInput({ ...car, v: car.v * 1.1 }, rivals, 0.08)
  input.gas = Math.min(input.gas, cautious.gas)
  input.brake = Math.max(input.brake, cautious.brake)
  if (car.manual) input.shift = Math.sign(gearInfo(car.v).gear - car.gear)
  // Tag each command with its source tick so a missed braking or steering
  // update can be distinguished from a repeatable handling problem.
  client.send('input', { ...input, phase: state.phase, inputId: state.tick + 1 })
}

try {
  let host = await connect()
  const guest = await connect()
  host.send('create', { driver: 4, setup: 1, bias: 54.5, manual: true, reconnect: true })
  const { code, returnKey, you: owner } = await host.next('lobby')
  host.send('settings', { fill: false, qualifying: true, difficulty: 'hard' })
  await host.next('lobby')
  guest.send('join', { driver: 7, setup: 1, bias: 58, code, reconnect: true })
  const lobby = await host.next('lobby')
  const visitor = await guest.next('lobby')
  assert.ok(visitor.qualifying)
  assert.equal(visitor.difficulty, 'hard')
  assert.deepEqual(lobby.players, visitor.players)
  const pole = visitor.you
  let lastPacket = performance.now()
  const recent = []
  const paired = async () => {
    const [a, b] = await Promise.all([host.next(), guest.next()])
    const now = performance.now()
    const gapMs = Math.round(now - lastPacket)
    lastPacket = now
    assert.deepEqual(a, b)
    assert.equal(a.host, owner)
    assert.equal(a.difficulty, 'hard')
    assert.equal(a.aiField, false)
    for (const c of a.cars) {
      if (c.start !== 'away' || c.finish) continue
      const { driver, s, d, v, steer, brake, throttle, heldFor } = c
      const ageTicks = c.inputId ? a.tick + 1 - c.inputId : null
      recent.push({ driver, tick: a.tick, gapMs, ageTicks, heldFor, s, d, v, steer, brake, throttle })
      if (recent.length > 120) recent.shift()
      if (c.hits || (a.phase === 'race' && c.invalid))
        console.table(recent.filter((x) => x.driver === driver))
    }
    return a
  }

  guest.send('settings', { qualifying: false, laps: 5, difficulty: 'beginner' })
  guest.send('start')
  guest.send('ping')
  await guest.next('pong')
  host.send('start')
  let state = await paired()
  assert.equal(state.phase, 'qualifying')
  assert.equal(state.laps, 1)
  assert.deepEqual(
    state.cars.map((c) => [c.id, c.s, c.d, c.v]),
    [
      [owner, -400, 0, 60],
      [pole, -400, 0, 60],
    ],
  )
  host.send('again')
  host.send('settings', { qualifying: false, difficulty: 'beginner' })
  host.send('input', { phase: 'qualifying', time: 1, s: LENGTH, finish: 1, qualifying: { time: 1 } })
  let repair = false
  const crossed = new Map()
  let maxStation = 0
  while (state.phase === 'qualifying') {
    for (const c of state.cars) {
      assert.equal(c.hits, 0, `Impact for driver ${c.driver} at ${c.s} m, tick ${state.tick}`)
      assert.equal(c.draft, 0)
      assert.equal(c.best, 0)
      if (c.lap) {
        assert.equal(c.lap, 1)
        if (!crossed.has(c.id)) crossed.set(c.id, c.split)
        assert.equal(c.split, crossed.get(c.id))
      }
      if (c.id === pole) {
        // Capture the approach to the reported barrier contact after Turn 14.
        if (maxStation < 4131 && c.s >= 4131)
          console.table(recent.filter((x) => x.driver === c.driver).slice(-5))
        maxStation = Math.max(maxStation, c.s)
      }
      if (c.finish) continue
      if (c.id === owner && c.lap && !repair) {
        host.send('input', { phase: state.phase, reset: true })
        repair = true
      } else if (!c.repair) drive(c.id === owner ? host : guest, c, state)
    }
    state = await paired()
  }
  assert.equal(crossed.size, 2)
  assert.ok([...crossed.values()].every((t) => t > 4 && t < 10))
  assert.ok(maxStation > LENGTH - 7)
  assert.ok(repair)
  assert.equal(state.phase, 'lineup')
  assert.equal(state.tick, 0)
  const grid = state.cars.map((c) => [c.id, c.i, c.s, c.d])
  assert.deepEqual(grid, [
    [pole, 0, -5, -2.65],
    [owner, 1, -12, 2.65],
  ])
  const [first, second] = state.cars
  assert.ok(!first.qualifying.invalid && first.qualifying.time > 90 && first.qualifying.time < 150)
  assert.deepEqual(second.qualifying, { time: 0, invalid: true })
  assert.deepEqual(
    state.cars.map((c) => [c.driver, c.setup, c.bias, c.manual]),
    [
      [7, 1, 58, false],
      [4, 1, 54.5, true],
    ],
  )
  for (const c of state.cars) {
    assert.equal(c.start, 'grid')
    assert.ok(!c.v && !c.finish && !c.lap && !c.split && !c.penalty && !c.wear && !c.repair)
    assert.ok(!c.damage.some(Boolean))
  }
  console.log(
    'Before lights, guest then host',
    state.cars.map((c) => [c.driver, c.qualifying, c.i, c.s, c.d]),
  )
  // Drop the host after the guest has taken pole. The room temporarily
  // passes to the guest, then both peers receive the same return snapshot.
  host.drop()
  do state = await guest.next()
  while (state.host === owner)
  assert.equal(state.host, pole)
  assert.ok(state.cars[1].bot)
  host = await connect()
  host.send('resume', { code, returnKey, driver: 0, manual: false })
  state = await host.next()
  let other
  do other = await guest.next()
  while (other.host !== owner)
  assert.deepEqual(state, other)
  assert.equal(state.host, owner)
  assert.equal(state.difficulty, 'hard')
  assert.equal(state.aiField, false)
  assert.ok(state.cars[1].manual && !state.cars[1].bot)
  host.send('input', { phase: 'lineup', gas: 1 })
  while (state.phase === 'lineup') state = await paired()
  assert.equal(state.phase, 'race')
  assert.equal(state.tick, -312)
  guest.send('input', { phase: 'qualifying', gas: 1, reset: true, shift: 1 })
  const reds = new Set()
  let early = false
  while (state.tick < 0) {
    assert.deepEqual(
      state.cars.map((c) => [c.id, c.i, c.s, c.d]),
      grid,
    )
    assert.equal(state.cars[0].penalty, 0)
    reds.add(lightCount(state.tick))
    if (state.tick >= -180 && !early) {
      assert.equal(state.cars[1].penalty, 0)
      host.send('input', { phase: 'race', gas: 1 })
      host.send('input', { phase: 'race', gas: 0 })
      early = true
    }
    state = await paired()
  }
  assert.deepEqual([...reds], [0, 1, 2, 3, 4, 5])
  assert.equal(state.tick, 0)
  assert.equal(state.cars[1].penalty, 5)
  let moving = false
  let nextReport = 1800
  while (!state.done) {
    if (state.tick >= nextReport) {
      console.log(
        'Race progress (m)',
        state.cars.map((c) => Math.round(c.s)),
      )
      nextReport += 1800
    }
    for (const c of state.cars) {
      assert.ok(
        !c.hits && !c.invalid,
        `Unclean race lap for driver ${c.driver} at ${c.s} m, tick ${state.tick}`,
      )
      if (c.finish || state.tick < c.i * 120) continue
      drive(c.id === owner ? host : guest, c, state)
    }
    if (!moving && state.tick > 180) {
      assert.ok(state.cars.every((c) => c.start === 'away' && c.v > 0 && c.s > grid[c.i][2]))
      assert.deepEqual(
        state.cars.map((c) => [c.id, c.driver, c.i]),
        [
          [pole, 7, 0],
          [owner, 4, 1],
        ],
      )
      console.log(
        'After launch, guest then host',
        state.cars.map((c) => [c.driver, c.i, c.s, c.d, c.v, c.penalty]),
      )
      moving = true
    }
    state = await paired()
  }
  assert.ok(moving)
  assert.ok(state.cars.every((c) => c.finish > 90 && c.best && !c.hits))
  assert.equal(officialTime(state.cars[1]), state.cars[1].finish + 5)
  assert.equal(state.cars[0].penalty, 0)
  assert.equal(state.cars.slice().sort(order)[0].id, pole)
  console.log('Official times', state.cars.map(officialTime))
  guest.send('again')
  guest.send('ping')
  await guest.next('pong')
  host.send('again')
  for (const [client, before] of [
    [host, lobby],
    [guest, visitor],
  ]) {
    const after = await client.next('lobby')
    assert.notEqual(after.returnKey, before.returnKey)
    assert.deepEqual({ ...after, returnKey: before.returnKey }, before)
  }
  host.send('settings', { qualifying: false })
  for (const client of [host, guest]) assert.equal((await client.next('lobby')).qualifying, false)
  host.send('start')
  const quick = await paired()
  assert.equal(quick.phase, 'race')
  assert.equal(quick.tick, -312)
  assert.deepEqual(
    quick.cars.map((c) => c.id),
    [owner, pole],
  )
  console.log('Same seats and host on rematch. Switching qualifying off restored the original grid.')
} finally {
  for (const ws of sockets) ws.close()
}
