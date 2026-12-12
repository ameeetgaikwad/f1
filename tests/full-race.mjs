// Long-running, opt-in two-client race against a real server. Neither client
// has privileged access. They send only steering, throttle, brake and resets.
import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { botInput, step } from '../src/sim.js'
import { order } from '../src/race.js'
import { LENGTH } from '../src/track.js'
import { pitInput } from './pit-input.js'
const pitStop = process.env.PITS === '1'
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
      const onPacket = (raw) => {
        const msg = JSON.parse(raw)
        if (msg.type !== 'race') return
        if (msg.done) {
          clearTimeout(timer)
          ws.off('message', onPacket)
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
        if (car.i === 0 && msg.tick >= report) {
          report += 1200
          console.log(
            'Race time',
            msg.tick / 60,
            's, distance',
            msg.cars.map((c) => Math.round(c.s)),
          )
        }
        if (car.v < 3 && msg.tick > 150 && !car.pitApproach && !car.pitService) stuck++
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
  const [a, b] = await Promise.all([connect(), connect()])
  a.send('create', { driver: pitStop ? 20 : 0 })
  const room = await a.next('lobby')
  a.send('settings', { fill: false, laps })
  await a.next('lobby')
  b.send('join', { code: room.code, driver: 2 })
  const [host, guest] = await Promise.all([a.next('lobby'), b.next('lobby')])
  const finish = Promise.all([a.run(host.you), b.run(guest.you)])
  a.send('start')
  const [result, other] = await finish
  const one = result.msg
  assert.deepEqual(one, other.msg)
  assert.equal(result.resets + other.resets, 0)
  if (pitStop) {
    assert.deepEqual(result.pitLog, other.pitLog)
    assert.deepEqual(
      result.pitLog.map((p) => p.status),
      ['track', 'in', 'box', 'tyres', 'release', 'track'],
    )
    assert.equal(result.pitLog[4].wear, 0)
    assert.ok(result.pitLog[2].wear > 0.1)
    assert.equal(result.pitLog[5].penalty, 0)
  }
  assert.equal(one.cars.length, 2)
  assert.ok(one.cars.every((c) => !c.bot && c.finish > 0 && c.best > 0))
  a.send('again')
  const [r, s] = await Promise.all([a.next('lobby'), b.next('lobby')])
  assert.deepEqual(r.players, s.players)
  console.log(
    'Identical results and rematch rooms. Race times in seconds',
    one.cars.sort(order).map((c) => c.finish),
  )
} finally {
  for (const ws of connections) ws.close()
}
