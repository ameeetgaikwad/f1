// Test-only replacements for the four sibling imports in the isolated UI runner.
// The plain canvas deliberately makes no claims about models or rendering.
import { makeCar } from '../../src/sim/sim.js'

const probe = (window.probe = {
  commands: [],
  poses: [],
  steps: [],
  sounds: [],
  sizes: [],
  closed: 0,
})
export const DT = 1 / 60
export const order = (a, b) => Number(a.dnf) - Number(b.dnf) || b.s - a.s
export function race(players, settings) {
  return {
    ...settings,
    phase: settings.laps ? 'race' : 'practice',
    tick: 0,
    done: false,
    cars: players.map((player, i) => ({
      ...makeCar(i),
      ...player,
      start: 'away',
      autoBrake: false,
      invalid: false,
      validLap: null,
      s: -i,
      d: 0,
      headlights: false,
      rpm: 1800,
      lap: 1,
      split: 0,
      last: 0,
      best: 0,
      finish: 0,
      dnf: false,
    })),
  }
}
export function play(state, { solo }) {
  probe.steps.push({ ...solo })
  state.tick++
  state.cars[0].v += solo.gas
  state.cars[0].headlights = solo.headlights
  solo.reset = false
}
probe.grid = (you = 'me', host = you, difficulty = 'intermediate') => ({
  type: 'lobby',
  code: 'ABCDE',
  you,
  host,
  laps: 1,
  difficulty,
  players: [
    { id: 'me', name: 'Rapid', carId: 'venue' },
    { id: 'other', name: '<b>Peer</b>', carId: 'venue' },
  ],
})
probe.packet = (frame, done = false, speeds = []) => {
  const { players, laps, difficulty, host } = probe.room
  const state = race(players, { laps, difficulty })
  state.cars[0].s = frame / 4
  for (const [i, speed] of speeds.entries()) state.cars[i].v = speed
  if (done) {
    state.cars[0].finish = 130.5
    state.cars[1].dnf = true
  }
  probe.receive({ type: 'race', ...state, tick: frame - 3, frame, host, done })
}
export function trackdayLink(initial, { receive, lost }) {
  probe.commands.push(initial)
  probe.receive = (event) => {
    if (event.type === 'lobby') probe.room = event
    receive(event)
  }
  probe.lost = lost
  return {
    ready: true,
    send(command) {
      probe.commands.push(command)
    },
    close() {
      probe.closed++
    },
  }
}
export function createRenderer(canvas) {
  if (sessionStorage.fail) throw new Error('test renderer failed')
  canvas.style.background = 'radial-gradient(ellipse at center, #52657a 10%,#142438 80%)'
  return {
    garage(choice) {
      probe.choice = { ...choice }
    },
    render(state, you, camera, dt, { showLine }) {
      const sent = you === 'solo' ? probe.steps.length : probe.commands.length
      probe.poses.push({ state: structuredClone(state), you, camera, dt, showLine, sent })
    },
    resize() {
      probe.sizes.push([canvas.clientWidth, canvas.clientHeight])
    },
    zoom(delta) {
      probe.zoom = delta
    },
    orbit(dx, dy) {
      probe.orbit = [dx, dy]
    },
    dispose() {
      probe.disposed = true
    },
  }
}
export function createAudio() {
  return Object.fromEntries(
    ['start', 'stop', 'update', 'dispose'].map((key) => [key, () => probe.sounds.push(key)]),
  )
}
