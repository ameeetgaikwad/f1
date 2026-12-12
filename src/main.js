import './style.css'
import { makeScene } from './scene.js'
import { drivers, grid, entry } from './roster.js'
import { DT, play, race } from './race.js'
import { step } from './sim.js'
import { controller } from './controls.js'
import { lightCount, startingInput } from './start.js'
import { menu, hud, results, telemetry, pause, soundBtn, clock } from './interface.js'
import { sound } from './audio.js'

const $ = (selector) => document.querySelector(selector)
const canvas = $('#world'),
  app = $('#app')
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches
const store = {
  get(k) {
    try {
      return Number(localStorage.getItem('rgp1-' + k)) || 0
    } catch {
      return 0
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('rgp1-' + k, String(v))
    } catch {}
  },
}
let invite = new URL(location.href).searchParams.get('room')?.trim().toUpperCase() || ''
if (!/^[A-Z0-9]{5}$/.test(invite)) invite = ''
let screen = invite ? 'multi' : 'home',
  prev = 'home',
  beforeHelp = 'home',
  driver = store.get('driver'),
  setup = store.get('setup'),
  laps = 1,
  best = store.get('best')
if (!drivers[driver]) driver = 0
if (![0, 1, 2].includes(setup)) setup = 0
let muted = Boolean(store.get('mute')),
  socket = null,
  room = null,
  busy = false,
  saveFromRoom = false
let state = null,
  me = null,
  practice = false,
  paused = false,
  view = store.get('view'),
  angleOffset = 0,
  toastTimeout
let then = performance.now(),
  carry = 0,
  lastDraw = 0,
  lastSent = -Infinity,
  lastPacket = 0,
  lastHud = 0
let drag = null,
  reset = false,
  target = null,
  lapSeen = 0
const gamepad = controller()
let pad = null
const keys = new Set(),
  fingers = new Map()
sound.mute(muted)

let scene
try {
  scene = await makeScene(canvas)
} catch (error) {
  app.innerHTML =
    '<div class="load"><div><h1>Grid unavailable</h1><p>Check your connection and enable WebGL 2, then reload.</p><button class="cmd red" onclick="location.reload()">Retry</button></div></div>'
  throw error
}
function message(text) {
  $('#toast').textContent = text
  clearTimeout(toastTimeout)
  toastTimeout = setTimeout(() => ($('#toast').textContent = ''), 3200)
}
function show(next) {
  if (screen === 'multi' && $('#code'))
    invite = $('#code')
      .value.trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 5)
  if (next === 'garage' && screen !== 'garage' && screen !== 'help') prev = screen
  screen = next
  app.innerHTML = menu({ screen, driver, setup, laps, room, muted, best, invite, busy })
  if (busy) for (const b of app.querySelectorAll('#sheet button')) b.disabled = true
  lastDraw = -Infinity
}
function clear() {
  if (me?.start === 'clutch' && !state?.done) {
    if (room) send('input', { cancel: true })
    else me.start = 'grid'
  }
  keys.clear()
  fingers.clear()
  reset = false
  document.querySelectorAll('.pressed').forEach((el) => el.classList.remove('pressed'))
}
function input() {
  if (paused) return { gas: 0, steer: 0, brake: 1, cancel: true }
  const held = (name, ...codes) => {
    if (codes.some((k) => keys.has(k))) return 1
    let value = 0
    for (const finger of fingers.values()) if (finger.name === name) value = Math.max(value, finger.value)
    return value
  }
  const steer = held('right', 'ArrowRight', 'KeyD') - held('left', 'ArrowLeft', 'KeyA')
  return {
    gas: Math.max(held('gas', 'ArrowUp', 'KeyW'), pad?.gas || 0),
    brake: Math.max(held('brake', 'ArrowDown', 'KeyS', 'Space'), pad?.brake || 0),
    steer: steer || pad?.steer || 0,
    clutch: !!(held('clutch', 'ShiftLeft', 'ShiftRight') || pad?.clutch),
  }
}
function startEdge() {
  if (!me || me.start === 'away' || paused || state.done) return
  const control = input()
  if (room) {
    send('input', { ...control, red: state.tick < 0 })
    lastSent = performance.now()
  } else startingInput(me, control, state.tick)
}
function start(r) {
  state = r
  screen = 'race'
  paused = false
  lapSeen = 0
  me = r.cars.find((c) => c.id === (room?.you || 'you'))
  then = performance.now()
  carry = 0
  lastSent = -Infinity
  lastHud = -Infinity
  target = null
  angleOffset = 0
  app.innerHTML = hud(muted)
  clear()
}
function solo(isPractice) {
  practice = isPractice
  const line = grid([entry('you', { driver, setup })], !practice)
  if (!practice) line.splice(3, 0, line.shift())
  start(race(line, practice ? Infinity : laps))
}
function raceMenu(value) {
  if (!state || state.done) return
  paused = value
  clear()
  if (paused) sound.stop()
  $('#overlay').innerHTML = paused ? pause(Boolean(room)) : ''
}
function recordBest() {
  if (me.best && (!best || me.best < best)) {
    best = me.best
    store.set('best', best)
  }
}
function finish() {
  if (screen === 'results') return
  screen = 'results'
  paused = false
  sound.stop()
  clear()
  $('#overlay').innerHTML = results(state, me, Boolean(room))
}
function send(type, fields = {}) {
  if (socket?.readyState === 1) socket.send(JSON.stringify({ type, ...fields }))
}
function disconnect() {
  if (socket) {
    const old = socket
    socket = null
    old.close()
  }
  busy = false
  room = null
  target = null
  saveFromRoom = false
}
function leave() {
  clearTimeout(toastTimeout)
  $('#toast').textContent = ''
  disconnect()
  clear()
  sound.stop()
  state = null
  me = null
  paused = false
  practice = false
  if (location.search) history.replaceState({}, '', location.pathname)
  show('home')
}
function connect(type) {
  if (busy) return
  const code = $('#code').value.trim().toUpperCase()
  if (type === 'join' && !/^[A-Z0-9]{5}$/.test(code)) {
    message('Enter the five-character room code.')
    $('#code').focus()
    return
  }
  busy = true
  show('multi')
  const ws = (socket = new WebSocket(
    (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/race',
  ))
  const limit = setTimeout(() => {
    if (socket === ws && busy) ws.close()
  }, 12000)
  ws.onopen = () => {
    if (socket === ws) send(type, { code, driver, setup })
  }
  ws.onclose = () => {
    clearTimeout(limit)
    if (socket !== ws) return
    leave()
    show('multi')
    message('Connection lost. Create a new room or rejoin.')
  }
  ws.onmessage = (e) => {
    if (socket !== ws) return
    const m = JSON.parse(e.data)
    if (m.type === 'error') {
      message(m.message)
      if (!room) {
        disconnect()
        show('multi')
      } else saveFromRoom = false
    }
    if (m.type === 'lobby') {
      clearTimeout(limit)
      const first = !room
      room = m
      busy = false
      if (first || saveFromRoom || !['garage', 'help'].includes(screen)) {
        const user = room.players.find((p) => p.id === room.you)
        if (first && driver !== user.driver)
          message('Driver taken. Another seat was selected. You can change it in the garage.')
        driver = user.driver
        setup = user.setup
        saveFromRoom = false
        state = me = null
        practice = paused = false
        clear()
        show('room')
      }
    }
    if (m.type === 'race') {
      if (!state) start(structuredClone(m))
      if (m.done) {
        state = m
        me = m.cars.find((c) => c.id === room.you)
        target = null
        recordBest()
        finish()
        $('#overlay').innerHTML = results(state, me, true)
        return
      }
      target = m
      lastPacket = performance.now()
    }
  }
}
// Smooth network corrections while retaining the server's timing and results.
function predict(dt, now, control) {
  if (!target) return
  const age = Math.max(0, Math.min(0.18, (now - lastPacket) / 1000))
  // Never predict lights-out. The server holds five reds for a secret interval.
  state.tick = target.tick < 0 ? target.tick : target.tick + Math.floor(age / DT)
  const alpha = 1 - Math.exp(-dt * 18)
  for (let i = 0; i < state.cars.length; i++) {
    const c = state.cars[i],
      a = target.cars[i]
    if (c === a) continue
    const local = c === me
    if (local && a.start === 'away' && state.tick > 0 && !a.finish && !a.repair) {
      let remaining = Math.min(dt, 0.1)
      while (remaining > 0) {
        const substep = Math.min(remaining, DT)
        step(c, control, substep)
        remaining -= substep
      }
    }
    const s = a.s + age * a.v * Math.cos(a.hdg + a.slip)
    const d = a.d + age * a.v * Math.sin(a.hdg + a.slip)
    const blend = local && Math.abs(c.s - s) < 4 && Math.abs(c.d - d) < 2 ? alpha : 1
    const next = { s: c.s + (s - c.s) * blend, d: c.d + (d - c.d) * blend }
    if (local) for (const k of ['hdg', 'steer', 'yaw', 'slip', 'v']) next[k] = c[k] + (a[k] - c[k]) * blend
    Object.assign(c, a, next)
  }
}
function action(a) {
  sound.unlock()
  if (a === 'sound') {
    muted = !muted
    sound.mute(muted)
    store.set('mute', +muted)
    $('[data-a="sound"]').outerHTML = soundBtn(muted)
    return
  }
  if (a === 'screen') {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else document.documentElement.requestFullscreen().catch(() => message('Full screen is unavailable.'))
    return
  }
  if (state) {
    if (a === 'exit') leave()
    else if (a === 'restart') {
      sound.stop()
      solo(practice)
    } else if (a === 'again') send('again')
    else if (a === 'pause' || a === 'resume') raceMenu(!paused)
    else if (!paused && !state.done) {
      if (a === 'cam') {
        view = (view + 1) % 3
        store.set('view', view)
        message(['Chase camera', 'Cockpit camera', 'Close chase camera'][view])
      }
      if (a === 'reset' && state.tick > 0) {
        reset = true
        lastSent = -Infinity
      }
    }
    return
  }
  if (a === 'back') {
    if (screen === 'home') return
    if (screen === 'room' || busy) {
      leave()
      return
    }
    if (screen === 'help') return show(beforeHelp)
    if (screen === 'garage') {
      driver = room ? room.players.find((p) => p.id === room.you).driver : store.get('driver')
      setup = room ? room.players.find((p) => p.id === room.you).setup : store.get('setup')
      return show(prev)
    }
    return show('home')
  }
  if (a === 'help') {
    if (screen !== 'help') beforeHelp = screen
    return show(screen === 'help' ? beforeHelp : 'help')
  }
  if (a === 'save') {
    if (room) {
      saveFromRoom = true
      send('choose', { driver, setup })
      return
    }
    store.set('driver', driver)
    store.set('setup', setup)
    return show(prev)
  }
  if (a === 'go' || a === 'practice') return solo(a === 'practice')
  if (a === 'create' || a === 'join') return connect(a)
  if (a === 'copy') {
    const url = location.origin + '/?room=' + room.code
    if (navigator.clipboard)
      navigator.clipboard
        .writeText(url)
        .then(() => message('Invite link copied'))
        .catch(() => prompt('Copy this invite link', url))
    else prompt('Copy this invite link', url)
    return
  }
  if (a === 'start') return send('start')
  if (a === 'fill') return send('settings', { fill: !room.fill })
  if (a.startsWith('laps-')) {
    const n = Number(a.slice(-1))
    if (room) return send('settings', { laps: n })
    laps = n
    return show(screen)
  }
  if (a.includes('-')) {
    const [item, dir] = a.split('-'),
      delta = dir === 'next' ? 1 : -1
    if (item === 'team') driver = (driver + delta * 2 + drivers.length) % drivers.length
    if (item === 'driver') driver = driver ^ 1
    if (item === 'setup') setup = (setup + delta + 3) % 3
    show('garage')
    $('[data-a="' + a + '"]').focus({ preventScroll: true })
    return
  }
  if (a === 'garage' && (screen === 'garage' || screen === 'help')) return
  show(a)
}
app.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]')
  if (b) action(b.dataset.a)
})
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') {
    if (e.key === 'Enter') action('join')
    if (e.key === 'Escape') action('back')
    return
  }
  if (!state) {
    if (e.key === 'Escape') action('back')
    if (e.key === 'Enter' && e.target === document.body && screen === 'home') action('single')
    if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      const buttons = [...document.querySelectorAll('#sheet button')]
      const idx = buttons.indexOf(document.activeElement)
      buttons[(idx + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length]?.focus()
    }
    return
  }
  if (e.code === 'Escape' && !e.repeat) {
    action('pause')
    return
  }
  if (paused || state.done) return
  if (e.code === 'KeyC' && !e.repeat) action('cam')
  if (e.code === 'KeyR' && !e.repeat) action('reset')
  if (
    e.code.startsWith('Arrow') ||
    ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight'].includes(e.code)
  ) {
    e.preventDefault()
    keys.add(e.code)
    if (!e.repeat) startEdge()
  }
})
window.addEventListener('keyup', (e) => {
  if (keys.delete(e.code)) startEdge()
})
app.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-key]')
  if (!b) return
  e.preventDefault()
  b.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, { name: b.dataset.key, x: e.clientX, y: e.clientY, value: 1 })
  startEdge()
  b.classList.add('pressed')
})
// Slide towards the centre to unwind steering, or down to feather a pedal.
app.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId)
  if (!f || f.name === 'clutch') return
  const delta = f.name === 'left' ? e.clientX - f.x : f.name === 'right' ? f.x - e.clientX : e.clientY - f.y
  f.value = Math.max(0, Math.min(1, (70 - delta) / 60))
})
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
  window.addEventListener(type, (e) => {
    const k = fingers.get(e.pointerId)?.name
    if (k) $('[data-key="' + k + '"]')?.classList.remove('pressed')
    if (fingers.delete(e.pointerId)) startEdge()
    if (drag?.id === e.pointerId) drag = null
  })
canvas.onpointerdown = (e) => {
  if (!state) {
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, offset: angleOffset }
  }
}
canvas.onpointermove = (e) => {
  if (drag && drag.id === e.pointerId) angleOffset = drag.offset + ((e.clientX - drag.x) / innerWidth) * 5
}
window.addEventListener('blur', clear)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clear()
    sound.stop()
    if (state && !room && !state.done) raceMenu(true)
  }
})
function frame(now) {
  const dt = Math.min(0.25, Math.max(0, (now - then) * 0.001))
  then = now
  pad = gamepad.read(action, !!state && !state.done)
  if (state) {
    const control = input()
    if (!state.done && (!paused || room)) {
      if (room) {
        if (now - lastSent >= 33 || reset) {
          send('input', { ...control, reset, red: state.tick < 0 })
          lastSent = now
          reset = false
        }
        predict(dt, now, control)
      } else {
        carry += dt
        while (carry >= DT && !state.done) {
          play(state, { you: { ...control, reset } })
          reset = false
          carry -= DT
        }
      }
      recordBest()
      if (lapSeen !== me.lap) {
        lapSeen = me.lap
        if (me.last) message('Lap ' + (me.lap - 1) + ' · ' + clock(me.last))
      }
      if (state.done) finish()
      if (!paused && !state.done) {
        sound.update(me, state.cars, control, state.tick)
        gamepad.vibrate(me, now)
      }
    }
    if (now - lastHud >= 33) {
      telemetry(state, me, practice, !!pad)
      lastHud = now
    }
  }
  const interval = state && !state.done && (!paused || room) ? 0 : state || reduce ? 250 : 1000 / 30
  if (now - lastDraw >= interval) {
    scene.draw({
      driver: me?.driver ?? driver,
      car: me,
      cars: state?.cars,
      view,
      dt: paused && !room ? 0 : dt,
      time: reduce ? 0 : now * 0.001,
      lights: state ? lightCount(state.tick) : 0,
      angleOffset,
    })
    lastDraw = now
  }
  requestAnimationFrame(frame)
}
show(screen)
requestAnimationFrame(frame)
