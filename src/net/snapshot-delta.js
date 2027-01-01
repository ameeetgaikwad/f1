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
// Optional fields may come and go. Each object ends with them, null if absent.
export function snapshotChanges(optional = []) {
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
      else {
        for (const name in value)
          if (value[name] !== undefined && !optional.includes(name)) visit(name, value[name])
        for (const name of optional) visit(name, value[name] ?? null)
      }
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
export function applyChanges(snapshot, changes, optional = []) {
  let at = 0
  let skip = changes[0] ?? Infinity
  function copy(value) {
    if (Array.isArray(value)) return value.map((item) => copy(item))
    if (nested(value)) {
      const next = {}
      for (const name in value) if (!optional.includes(name)) next[name] = copy(value[name])
      for (const name of optional) {
        const item = copy(value[name] ?? null)
        if (item !== null) next[name] = item
      }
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

// The same list as bytes, less than half the size of its JSON. Each pair is two
// numbers in base 128. An odd first number means that the change is not a whole
// number and follows as JSON text, with its length as the second number.
export function packChanges(changes) {
  const bytes = []
  function put(n) {
    for (; n > 127; n = Math.floor(n / 128)) bytes.push((n % 128) + 128)
    bytes.push(n)
  }
  for (let i = 0; i < changes.length; i += 2) {
    const change = changes[i + 1]
    const whole = Number.isInteger(change) && Math.abs(change) < 2 ** 51
    put(changes[i] * 2 + !whole)
    if (whole) put(change < 0 ? -change * 2 - 1 : change * 2)
    else {
      const text = new TextEncoder().encode(JSON.stringify(change))
      put(text.length)
      for (const byte of text) bytes.push(byte)
    }
  }
  return Uint8Array.from(bytes)
}

export function unpackChanges(bytes) {
  const changes = []
  let at = 0
  function take() {
    let n = 0
    let place = 1
    for (; bytes[at] > 127; place *= 128) n += (bytes[at++] - 128) * place
    return n + bytes[at++] * place
  }
  while (at < bytes.length) {
    const head = take()
    const n = take()
    let change = n % 2 ? -(n + 1) / 2 : n / 2
    if (head % 2) change = JSON.parse(new TextDecoder().decode(bytes.subarray(at, (at += n))))
    changes.push((head - (head % 2)) / 2, change)
  }
  return changes
}

// A GP car has these only while the server drives it with a numbered input.
export const inputFields = ['inputId', 'heldFor']

// Reads one GP connection: full snapshots and other messages as JSON text, packed
// changes as binary. Changes without a snapshot to apply them to give nothing.
export function snapshotReader() {
  let race
  return (data) => {
    const packet =
      typeof data === 'string'
        ? JSON.parse(data)
        : race && applyChanges(race, unpackChanges(new Uint8Array(data)), inputFields)
    if (packet?.type === 'race') race = packet
    return packet
  }
}
