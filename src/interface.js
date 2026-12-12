import { sample, LENGTH, TURNS, wrap } from './track.js'
import { gearInfo, cornerSpeed } from './sim.js'
import { order, DT } from './race.js'
import { drivers, setups } from './roster.js'
const paths = {
  single: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/>',
  multi:
    '<circle cx="9" cy="7" r="3.6"/><path d="M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v2m0-17a3.5 3.5 0 0 1 0 6.8M18 14q4 1 4 5v2"/>',
  garage: '<path d="M2 21V8l10-5 10 5v13M6 21V10h12v11M6 14h12M6 18h12"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q7 7 0 14"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3Zm13 0 6 6m-6 0 6-6"/>',
  screen: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  keys: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8"/>',
  pause: '<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  cam: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
  reset: '<path d="M3 12a9 9 0 1 0 2-6l-2 3m0-6v6h6"/>',
  flag: '<path d="M5 22V3c6-4 8 4 15 0v11c-7 4-9-4-15 0"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16H3V3h13v1"/>',
  arrow: '<path d="M3 12h18m-7-7 7 7-7 7"/>',
  settings:
    '<path d="M3 7h7m5 0h6M3 17h12m4 0h2"/><circle cx="12" cy="7" r="2"/><circle cx="17" cy="17" r="2"/>',
}
export const icon = (k) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none">${paths[k]}</svg>`
export const bt = (id, label, k, cls = '') =>
  `<button class="${cls}" data-a="${id}" aria-label="${label}" title="${label}">${icon(k)}</button>`
const cmd = (id, label, cls = '', glyph = 'right') =>
  `<button data-a="${id}" class="cmd ${cls}"><b>${label}</b>${icon(glyph)}</button>`
export const soundBtn = (muted) =>
  bt('sound', muted ? 'Enable sound' : 'Mute sound', muted ? 'mute' : 'sound', 'tool')
const logo = `<div class="brand" aria-label="Redline GP"><svg viewBox="0 0 74 40" fill="currentColor"><path d="M0 37 18 4h46q13 0 5 13l-5 8H49l8 12H39L26 17h27l2-4H27L14 37z"/></svg><span>REDLINE <i>GP</i></span></div>`
export function clock(seconds) {
  if (!seconds) return '–:––.–––'
  const ms = Math.round(seconds * 1000)
  return (
    Math.floor(ms / 60000) +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}
const point = (s) => {
  const { x, z } = sample(s)
  return [Math.round((x * 0.75 - z * 0.661 + 340) * 0.19), Math.round((z * 0.75 + x * 0.661 + 195) * 0.19)]
}
const trace = Array.from({ length: 490 }, (_, i) => point((i * LENGTH) / 490))
const bounds = [0, 1]
  .map((axis) => trace.map((p) => p[axis]))
  .map((a) => [Math.min(...a) - 10, Math.max(...a) + 10])
const box = [...bounds.map((a) => a[0]), ...bounds.map((a) => a[1] - a[0])].join(' ')
const route = 'M' + trace.map((p) => p.join(',')).join('L') + 'Z'
const map = (hud = false) =>
  `<svg class="map" viewBox="${box}"><path d="${route}" fill="none" stroke="#03080eb0" stroke-width="8" stroke-linejoin="round"/><path d="${route}" fill="none" stroke="#fff" stroke-width="4.5" stroke-linejoin="round"/>${hud ? '<g id="dots"></g>' : `<circle cx="${trace[0][0]}" cy="${trace[0][1]}" r="6" fill="#ff372c"/>`}</svg>`
function card(d) {
  return `<span class="number" style="--team:${d.color}">${d.num}</span><span class="driver-text"><strong>${d.name}</strong><small><em style="background:${d.color}"></em>${d.team}</small></span>`
}
const track = `<div class="venue">${map()}<div><strong>Circuit de Monaco</strong><small><i class="flag"></i> Monte Carlo <span>3.337 km</span>19 turns</small></div></div>`
const lapsSelect = (laps, choose = true) =>
  `<div class="lapselect">Laps ${choose ? [1, 3, 5].map((n) => `<button data-a="laps-${n}" class="${n === laps ? 'active' : ''}">${n}</button>`).join('') : laps}</div>`
const steps = (label, action, text) =>
  `<div class="stepper"><small>${label}</small><div>${bt(action + '-prev', 'Previous ' + label, 'left')}<b>${text}</b>${bt(action + '-next', 'Next ' + label, 'right')}</div></div>`
export function menu({ screen, driver, setup, laps, room, muted, best, invite, busy }) {
  const d = drivers[driver]
  const home = screen === 'home'
  const host = room?.players[0].id === room?.you
  const back = `<button class="back" data-a="back">${icon('left')} Back</button>`
  let body = ''
  switch (screen) {
    case 'home':
      body = ['Single player', 'Multiplayer', 'Garage']
        .map(
          (name, i) =>
            `<button data-a="${['single', 'multi', 'garage'][i]}" class="mode ${i === 0 ? 'on' : ''}">${icon(['single', 'multi', 'garage'][i])}<b>${name}</b>${icon('right')}</button>`,
        )
        .join('')
      break
    case 'garage':
      body = `<h1>Garage</h1>${steps('Team', 'team', `<em style="background:${d.color}"></em>${d.team}`)}${steps('Driver', 'driver', '#' + d.num + ' ' + d.name)}${steps('Car setup', 'setup', setups[setup])}<p>${['Even balance between cornering grip and straight-line speed.', 'More grip through corners with a lower top speed.', 'Higher straight-line speed with less grip in corners.'][setup]}</p>${cmd('save', 'Confirm', 'red', 'arrow')}`
      break
    case 'single':
      body = `<h1>Single player</h1>${lapsSelect(laps)}${cmd('go', 'Race 7 opponents', 'red', 'flag')}${cmd('practice', 'Free practice')}${cmd('garage', 'Change car & driver')}<p>Brake before turning. Tap the steering keys for small corrections. ${best ? 'Personal best ' + clock(best) : ''}</p>`
      break
    case 'multi':
      body = `<h1>Multiplayer</h1>${cmd('create', 'Create room', 'red', 'multi')}<label for="code">Join a private race</label><div class="join"><input id="code" autocomplete="off" spellcheck="false" maxlength="5" placeholder="Room code" value="${invite}"><button data-a="join">Join ${icon('arrow')}</button></div>${cmd('garage', 'Change car & driver')}<p>${busy ? 'Connecting…' : 'Up to 8 drivers per room. Share the link or code with friends.'}</p>`
      break
    case 'room':
      body = `<h1>Race room</h1><button class="invite" data-a="copy"><b>${room.code}</b>Copy invite ${icon('copy')}</button>
 <div class="roster">${room.players.map((p, i) => `<div><em style="background:${drivers[p.driver].color}"></em>${drivers[p.driver].name} ${room.you === p.id ? '(you)' : ''}<small>${i === 0 ? 'Host' : 'Ready'}</small></div>`).join('')}</div>
 <div class="roomopts">${lapsSelect(room.laps, host)}<button data-a="fill" ${host ? '' : 'disabled'}>AI field · ${room.fill ? 'On' : 'Off'}</button></div>
 ${host ? cmd('start', 'Start race', 'red', 'flag') : '<p>Waiting for the host to start the race.</p>'}${cmd('garage', 'Change car & driver')}`
      break
    case 'help':
      body = `<h1>Controls</h1><div class="instructions">
 <div>Accelerate <b>W / ↑</b></div><div>Brake <b>S / ↓ / Space</b></div><div>Steer <b>A D / ← →</b></div><div>Camera <b>C</b></div><div>Reset car <b>R</b></div><div>Race menu <b>Esc</b></div></div>
 <p>Brake in a straight line, ease off as you turn and accelerate on exit. Gears shift automatically. On touchscreens, hold a pedal and tap the left or right arrow.</p>${cmd('back', 'Got it', 'red')}`
      break
  }
  return `<div class="menu ${screen}"><header>${home ? logo : back}<div class="tools">${bt('help', 'Controls', 'keys', 'tool')}${soundBtn(muted)}${document.fullscreenEnabled ? bt('screen', 'Full screen', 'screen', 'tool') : ''}</div></header><section id="sheet">${body}</section><footer>${track}<button class="driver" data-a="garage" aria-label="Select car and driver" ${screen === 'garage' || screen === 'help' ? 'disabled' : ''}>${card(d)}${icon('right')}</button></footer></div>`
}
export function hud(muted) {
  return `<div id="hud"><div id="board"></div><div class="race-tools">${soundBtn(muted)}${bt('cam', 'Change camera', 'cam', 'tool')}${bt('reset', 'Reset car', 'reset', 'tool')}${bt('pause', 'Race menu', 'pause', 'tool')}</div>
 <div id="signal"></div><div id="routecue"></div><div class="track-map">${map(true)}</div>
 <div id="telemetry"><div class="revs"><i></i></div><div class="metrics"><b id="gear"></b><span id="speed"></span><small>km/h</small></div><div id="timer"></div></div>
 <div id="touch">${['left', 'right', 'brake', 'gas'].map((k) => `<button data-key="${k}" aria-label="${k}">${k === 'gas' ? 'GAS' : k === 'brake' ? 'BRAKE' : icon(k)}</button>`).join('')}</div></div><div id="overlay"></div>`
}
export function pause(online) {
  return `<div class="pausepanel"><h1>${online ? 'Race menu' : 'Paused'}</h1>${online ? '<p>The online race continues.</p>' : ''}${cmd('resume', 'Resume', 'red')}${online ? '' : cmd('restart', 'Restart')}${cmd('exit', 'Leave race')}</div>`
}
export function results(state, me, online) {
  const sorted = state.cars.slice().sort(order)
  return `<div class="pausepanel results"><h1>Race results</h1><p>Circuit de Monaco · ${state.laps} lap${state.laps === 1 ? '' : 's'} · Best lap ${clock(me.best)}</p><div class="classification">${sorted.map((c, i) => `<div class="${c.id === me.id ? 'me' : ''}"><b>${i + 1}</b><em style="background:${drivers[c.driver].color}"></em>${drivers[c.driver].name} ${c.id === me.id ? '(you)' : ''}<span>${c.finish ? clock(c.finish) : state.firstHuman && c.bot ? 'Behind' : 'DNF'}</span></div>`).join('')}</div>${online ? (state.cars.find((c) => !c.bot)?.id === me.id ? cmd('again', 'Back to room', 'red') : '<p>Waiting for host to return to the room.</p>') : cmd('restart', 'Race again', 'red')}${cmd('exit', 'Main menu')}</div>`
}
export const lightCount = (tick) =>
  tick < 0 ? Math.max(0, Math.min(5, Math.floor((tick + 225) / 35) + 1)) : 0
const $ = (s) => document.querySelector(s)
function content(el, text) {
  if (el._html !== text) {
    el.innerHTML = text
    el._html = text
  }
}
export function telemetry(r, c, practice) {
  const tick = r.tick
  const sorted = r.cars.slice().sort(order),
    pos = sorted.indexOf(c)
  const start = Math.max(0, Math.min(pos - 1, sorted.length - 4))
  const rows = sorted.slice(start, start + 4)
  content(
    $('#board'),
    `<div class="position">${practice ? 'Practice' : 'P' + (pos + 1) + '<small> / ' + sorted.length + '</small>'} <span>Lap ${c.lap || 1}${practice ? '' : ' / ' + r.laps}</span></div>${practice ? '<div>Best ' + clock(c.best) + '</div>' : rows.map((v, i) => `<div class="${v === c ? 'highlight' : ''}"><b>${start + i + 1}</b><em style="background:${drivers[v.driver].color}"></em>${drivers[v.driver].tag}<span>${v.finish ? 'FLAG' : v === c ? 'YOU' : v.bot ? 'AI' : ''}</span></div>`).join('')}`,
  )
  const { gear, rpm } = gearInfo(c.v)
  $('#gear').textContent = gear
  $('#speed').textContent = Math.round(c.v * 3.6)
  $('.revs i').style.transform = 'scaleX(' + Math.min(1, rpm / 12700) + ')'
  $('#timer').textContent = clock(c.finish ? c.last : Math.max(0, tick * DT - c.split))
  const lights = lightCount(tick)
  content(
    $('#signal'),
    c.finish
      ? 'Finished · Waiting for drivers'
      : tick < 0
        ? `<div class="lamps">${Array.from({ length: 5 }, (_, i) => `<i class="${i < lights ? 'lit' : ''}"></i>`).join('')}</div><span>Accelerate when the lights go out</span>`
        : tick < 54
          ? '<b>GO</b>'
          : c.off && c.v < 3
            ? '<span>Steer away from the wall or reset the car</span>'
            : '',
  )
  const s = wrap(c.s)
  const turn = TURNS.find((v) => s < v.end) || TURNS[0]
  const gap = s > turn.end ? turn.s + LENGTH - s : turn.s - s
  const target = cornerSpeed(turn.r)
  const mustBrake =
    c.v > target + 1.4 &&
    gap < Math.log((15.3 + 0.0068 * c.v * c.v) / (15.3 + 0.0068 * target * target)) / 0.0136 + c.v * 0.32 + 3
  content(
    $('#routecue'),
    `<div class="${mustBrake ? 'braking' : ''}">${icon(turn.dir > 0 ? 'right' : 'left')}${mustBrake ? 'Brake' : turn.name}<b>${Math.max(0, Math.round(gap / 5) * 5) || 'Apex'}${gap >= 2.5 ? ' m' : ''}</b></div><span>T${turn.n} · ${Math.round(target * 3.6)} km/h</span>`,
  )
  content(
    $('#dots'),
    [...r.cars.filter((a) => a !== c && !a.finish), c]
      .map((v) => {
        const [x, y] = point(v.s)
        return `<circle cx="${x}" cy="${y}" r="${v === c ? 8 : 4}" fill="${v === c ? '#ff372c' : 'white'}" stroke="${v === c ? 'white' : 'black'}" stroke-width="2"/>`
      })
      .join(''),
  )
}
