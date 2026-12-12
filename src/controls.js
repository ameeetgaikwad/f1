// Gamepads using the browser's standard mapping. Keep the centre of the rack
// precise while retaining full lock through the final hairpin.
const unit = (v) => Math.max(0, Math.min(1, v))
export function steeringAxis(axis) {
  const x = unit((Math.abs(axis) - 0.06) / 0.94)
  return Math.sign(axis) * x * (0.52 + 0.48 * x * x)
}
export function controller() {
  let active,
    previous = [],
    lastImpact = 0,
    nextPulse = 0
  const get = () => {
    const gamepads = navigator.getGamepads?.()
    if (gamepads) for (const pad of gamepads) if (pad?.mapping === 'standard' && pad.connected) return pad
    return null
  }
  return {
    read(action, racing) {
      const pad = (active = get())
      if (!pad) {
        previous = []
        return null
      }
      const key = (i) => pad.buttons[i]?.pressed || false
      const edge = (i, a) => {
        if (key(i) && !previous[i] && racing) action(a)
        previous[i] = key(i)
      }
      edge(9, 'pause')
      edge(3, 'mirror')
      edge(12, 'hud')
      edge(2, 'reset')
      edge(4, 'downshift')
      edge(5, 'upshift')
      return {
        device: pad,
        steer: steeringAxis(pad.axes[0] || 0),
        look: steeringAxis(pad.axes[2] || 0),
        gas: unit((pad.buttons[7]?.value - 0.035) / 0.965 || 0),
        brake: unit((pad.buttons[6]?.value - 0.035) / 0.965 || 0),
        clutch: key(4),
      }
    },
    vibrate(car, now) {
      const motor = active?.vibrationActuator
      if (!motor?.playEffect) return
      const crash = car.impact > lastImpact + 0.1 ? car.impact : 0
      lastImpact = car.impact
      const slip = Math.max(car.skid, car.kerb || 0, car.rough || 0)
      if (!crash && (now < nextPulse || slip < 0.18)) return
      nextPulse = now + (crash ? 170 : 70)
      motor
        .playEffect('dual-rumble', {
          duration: crash ? 135 + 120 * crash : 80,
          startDelay: 0,
          strongMagnitude: unit(crash + slip * 0.13),
          weakMagnitude: unit(crash * 0.6 + slip * 0.37),
        })
        ?.catch(() => {})
    },
  }
}
