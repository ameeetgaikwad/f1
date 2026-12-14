// This is a reference only. The input profile lives in Race menu → Controls.
const cap = (label) => `<kbd>${label}</kbd>`
const pair = (first, second) => cap(first) + cap(second)
const or = '<span class="key-or">or</span>'
const arrow = (
  direction,
) => `<svg class="key-arrow" role="img" aria-label="${direction} arrow" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
  <path transform="rotate(${{ Up: 0, Right: 90, Down: 180, Left: -90 }[direction]} 10 10)" d="M10 17V3M3 10l7-7 7 7"/>
</svg>`
const symbols = {
  Cross: '<path d="M6 6l12 12M18 6 6 18" stroke="#95beff"/>',
  Triangle: '<path d="M12 4 3 19h18z" stroke="#67ecc4"/>',
  Square: '<rect x="5" y="5" width="14" height="14" stroke="#ffabd5"/>',
}
const face = (name) =>
  `<svg class="pad-face" aria-hidden="true" viewBox="0 0 24 24" stroke-width="2.5" fill="none" stroke-linejoin="round">${symbols[name]}</svg>${name}`

const rows = [
  ['Hold clutch', cap('Shift'), face('Cross') + ' <small>A on Xbox</small>'],
  ['Accelerate', cap('W') + or + cap(arrow('Up')), cap('R2')],
  ['Brake', cap('S') + or + cap(arrow('Down')) + or + cap('Space'), cap('L2')],
  ['Steer', pair('A', 'D') + or + pair(arrow('Left'), arrow('Right')), 'Left stick'],
  ['Shift down', cap('Q'), cap('L1')],
  ['Shift up', cap('E'), cap('R1')],
  ['Glance left', cap('Z'), 'Right stick ' + arrow('Left')],
  ['Glance right', cap('X'), 'Right stick ' + arrow('Right')],
  ['Wide mirror', cap('C'), face('Triangle')],
  ['Toggle HUD', cap('H'), 'D-pad ' + arrow('Up')],
  ['Recover & repair', cap('R'), face('Square')],
  ['Race menu', cap('Esc'), cap('Options')],
]
const tips = [
  'Tap a steering key to correct your line. Hold it to turn.',
  'Use the D-pad or left stick. Move up or down to a setting, then left or right to change it. Menu / Options confirms the Garage or starts the race or qualifying in Single player or as host. Cross / A selects actions. Circle / B goes back. In Inspect car, orbit with the right stick and zoom with L2 or R2.',
]
const bindings = tips.map(
  (tip, index) => `<dl class="bindings">
  ${rows.map(([action, keyboard, controller]) => `<div><dt>${action}</dt><dd>${index ? controller : keyboard}</dd></div>`).join('')}
</dl><p class="device-tip">${tip}</p>`,
)

export function selectBindings(app, controller) {
  const tabs = app.querySelectorAll('.binding-tabs button')
  const selected = tabs[Number(controller)]
  for (const tab of tabs) {
    tab.setAttribute('aria-selected', tab === selected)
    tab.tabIndex = tab === selected ? 0 : -1
  }
  const panel = app.querySelector('#bindings')
  panel.setAttribute('aria-labelledby', selected.id)
  panel.innerHTML = bindings[Number(controller)]
  selected.focus({ preventScroll: true })
}
