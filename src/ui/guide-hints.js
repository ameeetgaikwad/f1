// These labels only change the guide. Every input stays live, including
// when someone previews another device without connecting it.
const inputs = {
  keys: { clutch: 'Shift', gas: 'W', brake: 'S', steer: 'A / D', down: 'Q', up: 'E' },
  pad: {
    clutch: 'Cross / A',
    gas: 'R2 / RT',
    brake: 'L2 / LT',
    steer: 'Left stick',
    down: 'L1 / LB',
    up: 'R1 / RB',
  },
  touch: { clutch: 'Clutch', gas: 'Gas', brake: 'Brake', steer: 'Arrows', down: '−', up: '+' },
}

export const picker = `<div class="hint-picker" role="group" aria-label="Show controls for">
  <button data-a="hint-keys">Keyboard</button>
  <button data-a="hint-pad">Controller</button>
  <button data-a="hint-touch">Touch</button>
</div>`

export function guideHints(app) {
  let choice
  return {
    select(device) {
      choice = device
    },
    device(pedal = false) {
      if (choice) return choice
      if (pedal || app.hasAttribute('data-gamepad')) return 'pad'
      // Match the cockpit. A secondary touchscreen on a laptop alone
      // doesn't make the on-screen pedals available.
      return app.dataset.input !== 'keys' && matchMedia('(pointer: coarse), (hover: none)').matches
        ? 'touch'
        : 'keys'
    },
    paint(device) {
      const hints = inputs[device]
      const group = app.querySelector('.hint-picker')
      if (group.dataset.device === device) return hints
      group.dataset.device = device
      for (const button of group.children)
        button.setAttribute('aria-pressed', button.dataset.a === 'hint-' + device)
      for (const label of app.querySelectorAll('[data-hint]')) label.textContent = hints[label.dataset.hint]
      return hints
    },
  }
}
