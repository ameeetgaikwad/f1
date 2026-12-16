// One driver name per browser, shared by the client, the server and the
// leaderboard. Nothing here touches storage or the DOM on import, so the
// server can load it. The server never trusts a name it receives: it runs
// cleanName() again and drops anything that fails. displayName() lives in
// src/race/roster.js, next to the roster names it falls back to.

export const NAME_KEY = 'rgp1-name'
export const NAME_MIN = 2
export const NAME_MAX = 16

// Letters and digits from any script, plus a space and - _ . '
// Combining marks, symbols, emoji, control, zero-width and direction
// characters are all rejected. Hangul fillers are letters that draw nothing.
const allowed = /^[\p{L}\p{N}][\p{L}\p{N} '._-]*$/u
const blank = /[ᅟᅠㅤﾠ]/u

// A small filter for obvious abuse. Roots in `anywhere` match inside a
// squashed copy of the name. Words in `whole` only match a complete word,
// so names such as Scunthorpe, Hancock, Dickson or Kshitij stay allowed.
const anywhere = [
  'nigger',
  'nigga',
  'faggot',
  'fagot',
  'fuck',
  'bitch',
  'whore',
  'retard',
  'dildo',
  'vagina',
  'hitler',
  'kkk',
  'motherf',
  'cocksuck',
  'blowjob',
  'jizz',
]
const whole = new Set([
  'fuk',
  'cunt',
  'shit',
  'shite',
  'cock',
  'dickhead',
  'piss',
  'twat',
  'wank',
  'wanker',
  'rape',
  'raper',
  'rapist',
  'pedo',
  'paedo',
  'pedophile',
  'nazi',
  'nazis',
  'anal',
  'anus',
  'sex',
  'porn',
  'slut',
  'fag',
  'fags',
  'kike',
  'spic',
  'chink',
  'coon',
  'tranny',
  'penis',
  'cum',
  'tits',
  'boobs',
  'ass',
  'arse',
  'asshole',
  'arsehole',
  'bastard',
  'bollocks',
  'prick',
  'nonce',
  'heil',
])
const leet = { 0: 'o', 1: 'i', 2: 'z', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g' }
const fold = (text) => text.toLowerCase().replace(/[0-9]/g, (d) => leet[d])

export function blocked(name) {
  // Split camelCase too, so BigShot is checked as "big" and "shot".
  const words = fold(name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'))
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
  const squashed = words.join('')
  const single = squashed.replace(/(.)\1+/g, '$1')
  if (anywhere.some((root) => squashed.includes(root) || single.includes(root))) return true
  return (
    words.some((word) => whole.has(word) || whole.has(word.replace(/(.)\1+/g, '$1'))) || whole.has(squashed)
  )
}

// Returns the cleaned name, or null if it is missing, too short or long,
// uses other characters or trips the word filter.
export function cleanName(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return null
  const name = raw.normalize('NFKC').replace(/\s+/gu, ' ').trim()
  const length = [...name].length
  if (length < NAME_MIN || length > NAME_MAX) return null
  if (!allowed.test(name) || blank.test(name) || blocked(name)) return null
  return name
}

const adjectives = [
  'Turbo',
  'Rapid',
  'Sly',
  'Brave',
  'Lucky',
  'Swift',
  'Daring',
  'Cosmic',
  'Sunny',
  'Mighty',
  'Nimble',
  'Fizzy',
  'Zippy',
  'Jolly',
  'Neon',
  'Late',
  'Apex',
  'Blazing',
  'Dizzy',
  'Plucky',
]
const nouns = [
  'Badger',
  'Otter',
  'Falcon',
  'Comet',
  'Gecko',
  'Panda',
  'Lynx',
  'Rocket',
  'Tiger',
  'Fox',
  'Hornet',
  'Koala',
  'Puffin',
  'Bison',
  'Raven',
  'Braker',
  'Llama',
  'Moose',
  'Walrus',
  'Wombat',
]
export const suggestions = adjectives.flatMap((a) => nouns.map((n) => a + ' ' + n))
export function suggestName(random = Math.random, previous) {
  const i = Math.floor(random() * suggestions.length) % suggestions.length
  return suggestions[i] === previous ? suggestions[(i + 1) % suggestions.length] : suggestions[i]
}

// The localStorage getter can itself throw. Keep one stable handle for
// this tab even if access is temporarily blocked during a save.
const local = {
  getItem: (key) => globalThis.localStorage.getItem(key),
  setItem: (key, value) => globalThis.localStorage.setItem(key, value),
  removeItem: (key) => globalThis.localStorage.removeItem(key),
}
// A failed rename can leave the old name readable. Don't advertise it on
// a lap or retry. A different value on disk can be a save from another tab.
const failedWrites = new WeakMap()
function readName(storage) {
  try {
    return cleanName(storage?.getItem(NAME_KEY))
  } catch {
    return undefined // could not read the previous value
  }
}
export function loadName(storage = local) {
  const name = readName(storage)
  if (!name) return null
  const failed = failedWrites.get(storage)
  if (failed && name !== failed.intended && (failed.previous === undefined || name === failed.previous))
    return null
  failedWrites.delete(storage)
  return name
}
// Saves a valid name and returns it, or returns null when nothing was saved.
export function saveName(name, storage = local) {
  const clean = cleanName(name)
  if (!clean || !storage || typeof storage !== 'object') return null
  const previous = readName(storage)
  try {
    storage.setItem(NAME_KEY, clean)
  } catch {}
  if (readName(storage) === clean) {
    failedWrites.delete(storage)
    return clean
  }
  failedWrites.set(storage, { previous, intended: clean })
  return null
}
export function storageWorks(storage = local) {
  try {
    storage.setItem(NAME_KEY + '-probe', '1')
    storage.removeItem(NAME_KEY + '-probe')
    return true
  } catch {
    return false
  }
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => entities[c])
