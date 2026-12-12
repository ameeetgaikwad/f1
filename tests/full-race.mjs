// Long-running, opt-in race with two or eight WebSocket drivers. No client
// has privileged access. They send only steering, throttle, brake and resets.
import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { botInput, step } from '../src/sim.js'
import { order } from '../src/race.js'
import { gridSize } from '../src/roster.js'
import { LENGTH } from '../src/track.js'
import { pitInput } from './pit-input.js'
const fieldSize = process.env.FULL === '1' ? gridSize : 2
const pitStop = process.env.PITS === '1'
const difficulty = process.env.DIFFICULTY
const withAI = Boolean(difficulty) && fieldSize < gridSize
const laps = pitStop ? 3 : 1
const url = new URL('/race', process.env.URL || 'http://localhost:5173')
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
const connections = []
async function connect() {
  const ws = new WebSocket(url)
  connections.push(ws)
  await once(ws, 'open')
  const send = (type, fields = {}) => ws.send(JSON.stringify({ type, ...fields }))
  const next = async (type) => {
    const [data] = await once(ws, 'message', { signal: AbortSignal.timeout(12000) })
    const m = JSON.parse(data)
    assert.equal(m.type, type)
    return m
  }
  let delay = Infinity
  for (let n = 0; n < 4; n++) {
    const start = performance.now()
    send('ping', { t: start })
    const ack = await next('pong')
    delay = Math.min(delay, performance.now() - ack.t)
  }
  const predict = Math.min(22, Math.round(delay * 0.06))
  console.log('Connected, round trip', Math.round(delay), 'ms')
  const history = []
  const pitLog = []
  let resets = 0
  let stuck = 0
  let report = 1200
  const run = (id) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Race timed out')), 210000 * laps)
      const onClose = (code) => {
        clearTimeout(timer)
        reject(new Error('Race connection closed before classification, WebSocket code ' + code))
      }
      ws.once('close', onClose)
      const onPacket = (raw) => {
        const msg = JSON.parse(raw)
        if (msg.type !== 'race') return
        if (difficulty) assert.equal(msg.difficulty, difficulty)
        if (msg.done) {
          clearTimeout(timer)
          ws.off('message', onPacket)
          ws.off('close', onClose)
          console.log('Finished with', resets, 'resets')
          resolve({ msg, pitLog, resets })
          return
        }
        if (msg.tick < 0) return
        if (pitStop) {
          const leader = msg.cars[0]
          const status = leader.pitService
            ? 'tyres'
            : leader.pitApproach
              ? 'box'
              : leader.pitServed
                ? 'release'
                : leader.inPits
                  ? 'in'
                  : 'track'
          if (pitLog.at(-1)?.status !== status) {
            pitLog.push({ status, tick: msg.tick, wear: leader.wear, penalty: leader.penalty })
            if (id === leader.id) console.log('Pit stop', pitLog.at(-1))
          }
        }
        const car = msg.cars.find((c) => c.id === id)
        if (car.finish) return
        // Space the start of the eight scripted laps by half a second.
        // This keeps the clean-lap check distinct from the impact test.
        if (fieldSize === gridSize && msg.tick < car.i * 30) return
        // Leave one lane open at lights-out. The slower client follows the
        // field so that all six AI cars can finish before classification.
        const lateStarter = withAI && car.i === 0
        if (lateStarter && msg.tick < 20 * 60) return
        if (car.i === 0 && msg.tick >= report) {
          report += 1200
          console.log(
            'Race time',
            msg.tick / 60,
            's, distance',
            msg.cars.map((c) => Math.round(c.s)),
          )
        }
        if (car.v < 3 && car.start === 'away' && !car.repair && !car.pitApproach && !car.pitService) stuck++
        else stuck = 0
        for (let j = 0; j < predict && history.length && !car.pitService && !car.pitApproach; j++) {
          const input = history[Math.max(0, history.length - Math.ceil((predict - j) / 3))]
          step(car, input, 1 / 60)
        }
        const throughPits = pitStop && car.i === 0 && car.s > LENGTH - 594 && car.s < LENGTH + 245
        const control = throughPits
          ? pitInput(car)
          : botInput(
              car,
              msg.cars.filter((c) => !c.finish),
              0.05,
              lateStarter ? 'beginner' : undefined,
            )
        if (stuck > 20) {
          control.reset = true
          stuck = 0
          resets++
        }
        history.push(control)
        if (history.length > 10) history.shift()
        send('input', control)
      }
      ws.on('message', onPacket)
    })
  return { send, next, run }
}
try {
  const guests = await Promise.all(Array.from({ length: fieldSize }, connect))
  const owner = guests[0]
  owner.send('create', { driver: pitStop ? 20 : 0 })
  const { code } = await owner.next('lobby')
  owner.send('settings', { fill: withAI, laps, difficulty })
  const settings = await owner.next('lobby')
  if (difficulty) assert.equal(settings.difficulty, difficulty)
  let lobby
  for (let i = 1; i < guests.length; i++) {
    const update = Promise.all(guests.slice(0, i + 1).map((client) => client.next('lobby')))
    guests[i].send('join', { code, driver: i * 2 })
    lobby = await update
    for (const peer of lobby) {
      assert.deepEqual(peer.players, lobby[0].players)
      assert.equal(peer.difficulty, settings.difficulty)
    }
  }
  assert.equal(new Set(lobby.map((peer) => peer.you)).size, fieldSize)
  if (fieldSize === gridSize) {
    const extra = await connect()
    extra.send('join', { code })
    assert.match((await extra.next('error')).message, /full/)
    console.log('All eight seats reserved. Extra client rejected.')
  }
  const finish = Promise.all(guests.map((client, i) => client.run(lobby[i].you)))
  owner.send('start')
  const results = await finish
  const result = results[0]
  const one = result.msg
  for (const peer of results) {
    assert.deepEqual(peer.msg, one)
    assert.deepEqual(peer.pitLog, result.pitLog)
    assert.equal(peer.resets, 0)
  }
  if (pitStop) {
    assert.deepEqual(
      result.pitLog.map((p) => p.status),
      ['track', 'in', 'box', 'tyres', 'release', 'track'],
    )
    assert.equal(result.pitLog[4].wear, 0)
    assert.ok(result.pitLog[2].wear > 0.1)
    assert.equal(result.pitLog[5].penalty, 0)
  }
  assert.equal(one.cars.length, withAI ? gridSize : fieldSize)
  assert.equal(one.cars.filter((c) => !c.bot).length, fieldSize)
  assert.ok(one.cars.every((c) => c.finish > 0 && c.best > 0))
  const rematch = Promise.all(guests.map((client) => client.next('lobby')))
  owner.send('again')
  const next = await rematch
  for (let i = 0; i < next.length; i++) assert.deepEqual(next[i], lobby[i])
  console.log(
    'Identical results and rematch rooms. Race times in seconds',
    one.cars.sort(order).map((c) => c.finish),
  )
} finally {
  for (const ws of connections) ws.close()
}
