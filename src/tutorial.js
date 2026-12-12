import { icon, startLights } from './interface.js'
import { lamps, lightCount, JUMP_PENALTY } from './start.js'
import { gearInfo, revLightOn } from './transmission.js'

// Private browsing can block either storage area. Even if both fail,
// remember the invitation and the outcome for the rest of this page.
const key = 'rgp1-tutorial'
let outcome
export function tutorialStatus(next) {
  if (!next && outcome) return outcome
  for (const storage of ['localStorage', 'sessionStorage']) {
    try {
      if (next) window[storage].setItem(key, next)
      const saved = window[storage].getItem(key)
      if (saved) return (outcome = saved)
    } catch {}
  }
  return (outcome = next)
}

const keys = { KeyW: 'gas', KeyE: 'up', KeyS: 'brake', KeyQ: 'down' }
const buttons = ['down', 'up', 'brake', 'gas']
const pedal = (action, label, hint) =>
  `<button class="cmd red" data-a="tutorial-${action}"><b>${label}</b><span>${hint}</span></button>`
const paddles = (target) =>
  `<div class="lesson-paddles">${['down', 'up']
    .map(
      (dir, i) =>
        `<button data-a="tutorial-${dir}" class="${dir === target ? 'target' : ''}">${icon(i ? 'plus' : 'minus')}<span>Shift ${dir}<small>${i ? 'E · R1' : 'Q · L1'}</small></span></button>`,
    )
    .join('')}</div>`

// Freeze the example at each decision. Use the wheel's real ratios and
// LED thresholds without touching a car, lap clock or garage setting.
function dash(gear, speed) {
  const { rpm } = gearInfo(speed, gear)
  const leds = Array.from({ length: 15 }, (_, i) => `<i class="${revLightOn(rpm, i) ? 'on' : ''}"></i>`)
  return `<div class="lesson-dash">
    <div class="lesson-revs" aria-hidden="true">${leds.join('')}</div>
    <div><small>Gear</small><b>${gear}</b></div>
    <div><b>${Math.round(speed * 3.6)}</b><small>km/h</small></div>
    <div><b>${rpm}</b><small>RPM</small></div>
  </div>`
}

export function firstDrive(app, manual) {
  const steps = [
    {
      action: 'gas',
      title: 'Race start',
      cue: 'Wait for all five red lights to go out. Then press the gas.',
      controls: pedal('gas', 'Gas', 'W · R2'),
      note: `Starting early costs ${JUMP_PENALTY} seconds in a race. For a clutch start, hold Shift, L1 or Clutch before adding gas. Release at lights-out.`,
    },
    {
      action: 'up',
      title: 'Shift up',
      display: dash(2, 42),
      cue: 'When the wheel’s rev lights fill, shift up for more speed. Try 3rd.',
      retry: 'The engine is near its limit. Use + to shift up to 3rd.',
      controls: paddles('up'),
      note: 'Automatic shifts for you as your speed changes. Try Manual here without changing your setup.',
    },
    {
      action: 'brake',
      title: 'Brake first',
      display: dash(3, 42),
      cue: 'In 3rd, the engine spins slower at the same speed. Brake in a straight line before the turn.',
      retry: 'Slow down first. Press the brake before shifting down.',
      controls: pedal('brake', 'Brake', 'S · L2'),
      note: 'You control the brakes in both Manual and Automatic.',
    },
    {
      action: 'down',
      title: 'Shift down',
      display: dash(3, 25),
      cue: 'Now shift down to 2nd. Lower gears help you accelerate out of slow turns.',
      retry: 'You’re slow enough now. Use − to shift down to 2nd.',
      controls: paddles('down'),
      note: 'The car blocks shifts that would spin the engine too fast. Slow down and try again.',
    },
    {
      title: 'Ready to drive',
      display: dash(2, 25),
      cue: 'Back in 2nd. Ease off the brake and steer with A and D, the left stick or the on-screen arrows.',
      controls: pedal('finish', 'Done', icon('arrow')),
      note: `Your gearbox is still <b>${manual ? 'Manual' : 'Automatic'}</b>. You can switch in the Garage.`,
    },
  ]
  let index = 0,
    lights = 1,
    previous = null
  const began = performance.now()

  function render() {
    const { title, display, cue, controls, note, action } = steps[index]
    const progress = action ? `${index + 1} / ${steps.length - 1}` : ''
    app.innerHTML = `<div class="menu tutorial">
      <header><button class="back" data-pad-back data-a="tutorial-skip">${icon('left')} Skip tutorial</button></header>
      <section id="sheet" aria-label="Driving tutorial">
        <div class="lesson-title"><h1>${title}</h1><span>${progress}</span></div>
        ${display || `<div class="lesson-lights">${startLights(lights)}</div>`}
        <p class="lesson-cue" id="lesson-cue" role="status">${cue}</p>
        ${controls}
        <p class="lesson-note" id="lesson-note">${note}</p>
      </section>
    </div>`
    const target = app.querySelector('.target, .cmd')
    target.setAttribute('data-pad-default', '')
    target.setAttribute('aria-describedby', 'lesson-cue lesson-note')
    target.focus({ preventScroll: true })
  }

  function press(input) {
    const { action, retry } = steps[index]
    if (!action) return
    if (input !== action) {
      if (retry) app.querySelector('.lesson-cue').textContent = retry
      return
    }
    if (lights) {
      app.querySelector('.lesson-cue').textContent =
        'Still red. Release the gas and press again when the lights go out.'
      return
    }
    index++
    render()
  }

  function frame(now, pad) {
    if (lights) {
      const count = lightCount(lamps[0] + Math.floor((Math.max(0, now - began) * 60) / 1000))
      if (count !== lights) {
        lights = count
        app.querySelector('.lesson-lights').innerHTML = startLights(lights)
        if (!lights)
          app.querySelector('.lesson-cue').textContent = 'GO! All five lights are out. Press the gas.'
      }
    }
    if (!pad || !document.hasFocus()) {
      previous = null
      return
    }
    // Sample the same standard controller as the race. Ignore already-held
    // inputs on entry/reconnection and ambiguous simultaneous presses.
    const held = buttons.filter((_, i) => pad.buttons[i + 4]?.pressed)
    if (previous && previous.index === pad.index && previous.id === pad.id) {
      const fresh = held.filter((b) => !previous.held.includes(b))
      if (fresh.length === 1) press(fresh[0])
    }
    previous = { index: pad.index, id: pad.id, held }
  }
  return { render, frame, press, key: (code) => keys[code], resetPad: () => (previous = null) }
}
