// Race snapshots are mostly repeats: the same fields, in the same order, with a
// few small changes. Send those changes as one flat JSON array,
//   [unchanged values to skip, change, unchanged values to skip, change, …]
// walking the snapshot in JSON order. Numbers are sent to four decimals, as the
// difference in steps of 0.0001. Anything else is sent as its new value.
// Each list applies to the previous snapshot, so a receiver that missed one
// needs a full snapshot before the next.
const scale = 10000
const open = Symbol('open')
const close = Symbol('close')
const nested = (value) => value !== null && typeof value === 'object'

function steps(value) {
  if (typeof value !== 'number') return value
  return Number.isFinite(value) ? Math.round(value * scale) : null
}

// Returns a function that compares each snapshot with the one before it. The
// result is null when fields appeared or went away, or there is none before it.
export function snapshotChanges() {
  const keys = []
  const values = []
  let at, same, skipped, changes

  function visit(key, value) {
    const before = values[at]
    const now = nested(value) ? open : steps(value)
    if (keys[at] !== key || (before === open) !== (now === open) || before === close) same = false
    keys[at] = key
    values[at++] = now
    if (now === open) {
      if (Array.isArray(value)) for (let i = 0; i < value.length; i++) visit(i, value[i])
      else for (const name in value) if (value[name] !== undefined) visit(name, value[name])
      if (values[at] !== close) same = false
      keys[at] = null
      values[at++] = close
    } else if (now === before) skipped++
    else {
      const number = typeof now === 'number'
      changes.push(skipped, number && typeof before === 'number' ? now - before : number ? now / scale : now)
      skipped = 0
    }
  }

  return (snapshot) => {
    at = skipped = 0
    same = true
    changes = []
    visit('', snapshot)
    if (at !== keys.length) same = false
    keys.length = values.length = at
    return same ? changes : null
  }
}

// A new snapshot, because the renderer still interpolates from the old one.
export function applyChanges(snapshot, changes) {
  let at = 0
  let skip = changes[0] ?? Infinity
  function copy(value) {
    if (Array.isArray(value)) return value.map((item) => copy(item))
    if (nested(value)) {
      const next = {}
      for (const name in value) next[name] = copy(value[name])
      return next
    }
    const number = typeof value === 'number'
    if (skip-- > 0) return number ? steps(value) / scale : value
    const change = changes[at + 1]
    at += 2
    skip = changes[at] ?? Infinity
    return number && typeof change === 'number' ? (steps(value) + change) / scale : change
  }
  return copy(snapshot)
}
