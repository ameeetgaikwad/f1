const keys = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'gas',
  ArrowUp: 'gas',
  KeyS: 'brake',
  ArrowDown: 'brake',
  Space: 'brake',
}
const shortcuts = { KeyC: 'camera', KeyH: 'lights', KeyR: 'reset', KeyM: 'sound' }
const clamp = (n) => Math.min(1, Math.max(0, n))
const axis = (n = 0) => Math.sign(n) * clamp((Math.abs(n) - 0.12) / 0.88)

function controller() {
  try {
    return [...(navigator.getGamepads?.() || [])].find(
      (item) => item?.mapping === 'standard' && item.buttons.length >= 8,
    )
  } catch {
    // A browser permissions policy can disable gamepads entirely.
    return null
  }
}

// Keyboard and pointer events and the polled pad feed the same held controls.
// Consume reset only on a sim tick or outgoing packet, never on a display frame.
export function controls(canvas, { signal, driving, garage, action, orbit, zoom, suspend, resume }) {
  const held = new Set()
  const touches = new Map()
  const drag = new Map()
  let steer = 0
  let reset = false
  let focused = !document.hidden
  let pad = null
  let armed = false
  let previous = new Set()

  function release() {
    held.clear()
    touches.clear()
    drag.clear()
    steer = 0
    reset = false
    pad = null
    armed = false
    document.querySelectorAll('.pressed').forEach((el) => el.classList.remove('pressed'))
  }

  function focus(active) {
    if (focused === active) return
    focused = active
    if (!active) {
      release()
      suspend()
    } else resume()
  }
  window.addEventListener('blur', () => focus(false), { signal })
  window.addEventListener('focus', () => focus(!document.hidden), { signal })
  document.addEventListener('visibilitychange', () => focus(!document.hidden && document.hasFocus()), {
    signal,
  })

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      const code = event.code
      document.body.classList.remove('pad')
      if (code === 'Escape') {
        event.preventDefault()
        if (!event.repeat) action('back')
        return
      }
      if (event.target instanceof HTMLInputElement) {
        if (code === 'Enter' && !event.repeat) {
          event.target.blur()
          if (event.target.id === 'code') action('join')
        }
        return
      }
      if (driving()) {
        if (!keys[code] && !shortcuts[code]) return
        event.preventDefault()
        if (!event.repeat) {
          if (keys[code]) held.add(code)
          else action(shortcuts[code])
        }
      } else if (garage()) {
        if (code === 'ArrowLeft' || code === 'ArrowRight') {
          event.preventDefault()
          action(code === 'ArrowLeft' ? 'prev' : 'next')
        }
        if (code === 'Equal' || code === 'Minus') zoom(code === 'Equal' ? -0.5 : 0.5)
      }
    },
    { signal },
  )
  window.addEventListener('keyup', (event) => held.delete(event.code), { signal })

  const distance = () => {
    const [a, b] = drag.values()
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  window.addEventListener(
    'pointerdown',
    (event) => {
      document.body.classList.remove('pad')
      if (event.button !== 0) return
      const el = event.target.closest('[data-hold]')
      if (el && driving()) {
        event.preventDefault()
        el.setPointerCapture(event.pointerId)
        touches.set(event.pointerId, { el, value: 1, x: event.clientX, y: event.clientY })
      } else if (event.target === canvas && garage()) {
        canvas.setPointerCapture(event.pointerId)
        drag.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }
    },
    { signal },
  )
  window.addEventListener(
    'pointermove',
    ({ pointerId, clientX: x, clientY: y }) => {
      const touch = touches.get(pointerId)
      if (touch) {
        const key = touch.el.dataset.hold
        const delta = key === 'left' ? x - touch.x : key === 'right' ? touch.x - x : y - touch.y
        touch.value = clamp(1 - delta / 72)
      }
      const old = drag.get(pointerId)
      if (old && garage()) {
        const before = drag.size === 2 ? distance() : 0
        drag.set(pointerId, { x, y })
        if (before) zoom((before - distance()) * 0.016)
        else if (drag.size === 1) orbit((x - old.x) * 0.009, (y - old.y) * 0.007)
      }
    },
    { signal },
  )
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    window.addEventListener(
      type,
      ({ pointerId }) => {
        touches.delete(pointerId)
        drag.delete(pointerId)
      },
      { signal },
    )
  }
  canvas.addEventListener(
    'wheel',
    (event) => {
      if (!garage()) return
      event.preventDefault()
      zoom(Math.sign(event.deltaY) * 0.4)
    },
    { passive: false, signal },
  )

  function navigate(direction) {
    const root = document.querySelector('dialog[open]') || document.querySelector('#app')
    const items = [...root.querySelectorAll('button:enabled,input:enabled')].filter(
      (el) => el.offsetWidth && !el.closest('[inert]'),
    )
    const current = items.indexOf(document.activeElement)
    const columns = root.nodeName === 'DIALOG' ? 6 : 1
    const step = [0, -columns, columns, -1, 1][direction]
    items[current < 0 ? 0 : (current + step + items.length) % items.length]?.focus()
  }

  function poll(dt) {
    if (!focused) return
    const device = controller()
    if (!device) {
      pad = null
      armed = false
      previous.clear()
      return
    }
    const pressed = new Set()
    device.buttons.forEach((b, i) => {
      if (b.pressed) pressed.add(i)
    })
    // The stick substitutes for the D-pad only while navigating menus.
    if (!driving()) {
      device.axes.slice(0, 2).forEach((value, i) => {
        if (Math.abs(value) > 0.55) pressed.add((i ? 12 : 14) + Number(value > 0))
      })
    }
    const fresh = [...pressed].filter((i) => !previous.has(i))
    previous = pressed
    if (!armed) {
      armed =
        !pressed.size &&
        !axis(device.axes[0]) &&
        device.buttons[6].value < 0.05 &&
        device.buttons[7].value < 0.05
      return
    }
    pad = device
    if (garage()) {
      const x = axis(device.axes[2]),
        y = axis(device.axes[3])
      if (x || y) orbit(x * 3 * dt, y * 2 * dt)
      const delta = device.buttons[6].value - device.buttons[7].value
      if (delta) zoom(delta * 3 * dt)
    }
    if (!fresh.length) return
    document.body.classList.add('pad')
    // A trigger crossing its pressed threshold must not swallow a simultaneous tool tap.
    const button = fresh.find((index) => index !== 6 && index !== 7)
    if (button === 9) action('menu')
    else if (driving()) {
      const command = { 2: 'reset', 3: 'camera', 12: 'lights', 13: 'sound' }[button]
      if (command) action(command)
    } else if (button === 1) action('back')
    else if (garage() && (button === 4 || button === 5)) action(button === 4 ? 'prev' : 'next')
    else if (button >= 12 && button <= 15) navigate(button - 11)
    else if (button === 0) {
      const el = document.activeElement
      if (el instanceof HTMLInputElement) action('keypad')
      else if (el instanceof HTMLButtonElement) el.click()
      else navigate(0)
    }
  }

  function read(dt) {
    const values = { left: 0, right: 0, gas: 0, brake: 0 }
    for (const code of held) values[keys[code]] = 1
    for (const { el, value } of touches.values()) {
      const key = el.dataset.hold
      values[key] = Math.max(values[key], value)
    }
    const aim = values.right - values.left
    const step = dt * (!aim || aim * steer < 0 ? 9 : 3.2)
    steer += Math.max(-step, Math.min(step, aim - steer))
    const stick = pad ? axis(pad.axes[0]) : 0
    return {
      steer: Math.abs(stick) > Math.abs(steer) ? stick : steer,
      gas: Math.max(values.gas, pad?.buttons[7].value || 0),
      brake: Math.max(values.brake, pad?.buttons[6].value || 0),
    }
  }

  return {
    poll,
    read,
    release,
    reset: () => {
      reset = true
    },
    takeReset() {
      const pulse = reset
      reset = false
      return pulse
    },
  }
}
