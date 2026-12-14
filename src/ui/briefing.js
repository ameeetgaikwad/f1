import './briefing.css'
import { logo } from './welcome.js'
import { icon } from './interface.js'
import { launch, corner, wheel } from './briefing-art.js'

// Keep the same control names in the drawing and its spoken description.
const inputs = {
  keys: { clutch: 'Shift', gas: 'W', brake: 'S', steer: 'A / D', down: 'Q', up: 'E' },
  pad: { clutch: 'Cross / A', gas: 'R2', brake: 'L2', steer: 'Left stick', down: 'L1', up: 'R1' },
  touch: { clutch: 'Clutch', gas: 'Gas', brake: 'Brake', steer: 'Arrows', down: '−', up: '+' },
}
const slides = [
  {
    title: 'Launch at<br> lights out',
    copy: 'Hold the clutch and gas. When all five red lights go out, release only the clutch.',
    note: 'One finger? Tap Clutch alone, then press Gas at GO.',
    art: launch,
    describe: ({ clutch, gas }) =>
      `On red hold ${clutch} and ${gas}. At GO release ${clutch} and keep holding ${gas}.`,
  },
  {
    title: 'Brake before<br> the bend',
    copy: 'Brake in a straight line. Ease off as you steer towards the inside kerb. Accelerate as you straighten up.',
    art: corner,
    describe: ({ brake, steer, gas }) => `Brake with ${brake}, steer with ${steer}, accelerate with ${gas}.`,
  },
  {
    title: 'Shift at<br> high revs',
    copy: 'In Manual, shift up when the rev lights fill. Shift down as you slow.',
    note: 'Prefer Automatic? Choose it in the Garage on any difficulty.',
    art: wheel,
    describe: ({ down, up }) => `In Manual, shift from second to third with ${up}. Shift down with ${down}.`,
  },
]

export function showBriefing(app, index, destination) {
  const { title, copy, note, art } = slides[index]
  const last = index === slides.length - 1
  const done = destination === 'home' ? 'Main menu' : 'Done'
  app.innerHTML = `<section class="briefing" aria-label="Driving guide">
    <header>${logo}
      <button class="back" data-a="briefing-skip" ${index ? '' : 'data-pad-back'}>Skip ${icon('right')}</button>
    </header>
    <div class="brief-body">
      <div class="brief-copy">
        <h2 id="brief-title">${title}</h2>
        <p id="brief-copy">${copy}</p>
        ${note ? `<p id="brief-note">${note}</p>` : ''}
        ${last ? `<button class="cmd" data-a="tutorial"><b>Try the controls</b>${icon('right')}</button>` : ''}
      </div>
      <svg class="brief-art" data-slide="${index}" viewBox="0 0 640 430" role="img" aria-labelledby="brief-description">
        <title id="brief-description"></title>${art()}
      </svg>
    </div>
    <footer>
      <div class="brief-progress">
        <span aria-hidden="true">0${index + 1} <span>/ 0${slides.length}</span></span>
        <span class="brief-sr" id="brief-step">Slide ${index + 1} of ${slides.length}</span>
        ${slides.map((_, i) => `<i class="${i === index ? 'current' : ''}"></i>`).join('')}
      </div>
      ${index ? `<button class="back" data-a="briefing-prev" data-pad-back>${icon('left')} Back</button>` : ''}
      <button class="cmd red" data-pad-default data-a="briefing-${last ? 'finish' : 'next'}"
        aria-describedby="brief-step brief-title brief-copy brief-description${note ? ' brief-note' : ''}">
        <b>${last ? done : 'Next'}</b>${icon('arrow')}
      </button>
    </footer>
  </section>`
  updateHints(app)
  app.querySelector('[data-pad-default]').focus({ preventScroll: true })
}

// Switching input should leave the current slide, animation and focus intact.
export function updateHints(app) {
  const drawing = app.querySelector('.brief-art')
  if (!drawing) return
  // Match the cockpit pedals and paddles. A tap on a laptop's secondary
  // touchscreen doesn't make those controls available in a race.
  const touch = app.dataset.input !== 'keys' && matchMedia('(pointer: coarse), (hover: none)').matches
  const device = app.hasAttribute('data-gamepad') ? 'pad' : touch ? 'touch' : 'keys'
  if (drawing.dataset.device === device) return
  drawing.dataset.device = device
  const hints = inputs[device]
  for (const label of drawing.querySelectorAll('[data-hint]')) label.textContent = hints[label.dataset.hint]
  drawing.querySelector('title').textContent = slides[drawing.dataset.slide].describe(hints)
}
