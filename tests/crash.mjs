// Two regular clients drive an impact, a false start and a full repair.
// Run on a local or deployed server with URL=https://... node tests/crash.mjs.
import { WebSocket } from 'ws'
import { on, once } from 'node:events'
import assert from 'node:assert/strict'
import { TYRE, ARM, flat, damageReport, repairTime } from '../src/damage.js'

const url = new URL('/race', process.env.URL || 'http://localhost:5173')
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
const sockets = []
const limit = AbortSignal.timeout(55000)
async function connect() {
  const ws = new WebSocket(url)
  sockets.push(ws)
  const stream = on(ws, 'message', { signal: limit })
  await once(ws, 'open', { signal: limit })
  return {
    send(type, fields = {}) {
      ws.send(JSON.stringify({ type, ...fields }))
    },
    async next(type) {
      const {
        value: [raw],
      } = await stream.next()
      const msg = JSON.parse(raw)
      assert.equal(msg.type, type, msg.message)
      return msg
    },
  }
}
try {
  const [a, b] = await Promise.all([connect(), connect()])
  a.send('create', { driver: 0, bias: 58 })
  const lobby = await a.next('lobby')
  a.send('settings', { fill: false })
  await a.next('lobby')
  b.send('join', { code: lobby.code, driver: 2 })
  await Promise.all([a.next('lobby'), b.next('lobby')])
  a.send('start')
  let waiting = false,
    damaged = false,
    stoppedAt = null,
    serviced = 0,
    serviceTick
  for (;;) {
    const [r, other] = await Promise.all([a.next('race'), b.next('race')])
    assert.deepEqual(r, other)
    const [driver, guest] = r.cars
    assert.equal(driver.penalty, 0)
    assert.equal(driver.bias, 58)
    if (r.tick < 0) {
      assert.equal(driver.s, -5)
      assert.equal(guest.s, -12)
      a.send('input', { gas: 0.75, clutch: true })
      b.send('input', { gas: 1 })
      continue
    }
    assert.equal(guest.penalty, 5)
    if (!waiting) {
      assert.equal(guest.s, -12)
      assert.equal(guest.start, 'lift')
      if (r.tick >= 25) {
        waiting = true
        console.log('Held throttle stayed on the grid after lights-out. Five second penalty recorded.')
      }
    }
    // Only a release and fresh press allow the second car to move.
    b.send(
      'input',
      !waiting
        ? { gas: 1 }
        : r.tick < 44
          ? { gas: 0 }
          : r.tick < 100
            ? { gas: 0.8, penalty: 0 }
            : { brake: 1, penalty: 0 },
    )
    if (!damaged) {
      a.send('input', { gas: 1 })
      if (!driver.wrecked) continue
      assert.ok(driver.damage[TYRE + 1] >= flat)
      assert.equal(driver.damage[ARM + 1], 1)
      assert.equal(driver.damage[1], 1)
      assert.equal(guest.start, 'away')
      assert.ok(guest.s > -12)
      assert.equal(Math.max(...guest.damage), 0)
      console.log('Shared impact at', Math.round(driver.s), 'm.', damageReport(driver).join(', '))
      damaged = true
      continue
    }
    if (driver.v > 0 && !serviced) continue
    if (stoppedAt === null) stoppedAt = driver.s
    assert.equal(driver.s, stoppedAt)
    if (!serviced && !driver.repair) {
      a.send('input', { reset: true, damage: [], s: 500, v: 45, bias: 53 })
      continue
    }
    if (driver.repair > 0) {
      if (!serviced) {
        serviceTick = r.tick
        serviced = repairTime(driver)
        assert.ok(serviced > 9 && Math.abs(serviced - driver.repair) < 0.1)
      }
      assert.ok(driver.wrecked && driver.invalid)
      assert.ok(driver.damage[ARM + 1] === 1 && driver.v === 0)
      a.send('input', { gas: driver.repair > 1 ? 1 : 0, repair: 0, damage: [], s: 500 })
      continue
    }
    assert.ok(Math.abs((r.tick - serviceTick) / 60 - serviced) < 0.11)
    assert.ok(driver.invalid && !driver.wrecked && driver.ghost > 0)
    assert.equal(Math.max(...driver.damage), 0)
    console.log(
      'Both clients confirmed',
      serviced,
      'seconds for repairs and an undamaged car at the same distance.',
    )
    break
  }
} finally {
  for (const ws of sockets) ws.terminate()
}
