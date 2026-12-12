// Server and local races use the same five red lamps and launch rules.
// The random wait after the fifth light never goes over the wire.
export const lamps = [-276, -216, -156, -96, -36, 0]
export const JUMP_PENALTY = 5
export const lightCount = (tick) => (tick < 0 ? lamps.filter((t) => t <= tick).length : 0)
const hold = Symbol('extra red light ticks')

export function gridClock(practice) {
  return practice ? { tick: 0 } : { tick: -312, [hold]: Math.floor(Math.random() * 115) }
}

export function advanceClock(state) {
  if (state.tick === -1 && state[hold] > 0) state[hold]--
  else if (++state.tick === 0) delete state[hold]
}

// Apply transitions on receipt as well as on simulation ticks. Even a tap
// shorter than 1/60s counts. A missing packet is never a clutch release.
export function startingInput(c, input, tick) {
  if (!input || !c.start || c.start === 'away' || c.bot) return
  if (input.cancel && !input.gas) {
    c.start = 'grid'
    return
  }
  const gas = input.gas > 0.06
  if (input.clutch) {
    c.start = 'clutch'
    return
  }
  if (c.start === 'lift') {
    if (!gas) c.start = 'grid'
    return
  }
  if (!gas && c.start !== 'clutch') return
  if (tick < 0 || input.red) {
    c.penalty = JUMP_PENALTY
    c.start = gas ? 'lift' : 'grid'
    return
  }
  c.start = 'away'
  c.reaction = tick / 60
}

// Free-revving the engine with the clutch in stores a short launch boost.
// Excess torque can still spin the driven tyres.
export function onGrid(c, input, tick, dt) {
  if (c.start === 'away') return false
  if (c.bot) {
    if (tick >= 12 + ((c.i * 7 + 3) % 14)) {
      c.start = 'away'
      c.reaction = tick * dt
      return false
    }
    c.start = 'clutch'
  } else startingInput(c, input, tick)
  if (c.start === 'away') return false
  const throttle = c.bot ? 0.68 + (c.i % 4) * 0.06 : input?.gas || 0
  c.throttle = c.start === 'clutch' ? throttle : 0
  c.rev += (c.throttle - c.rev) * (1 - Math.exp(-dt * 7))
  return true
}
