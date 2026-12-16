// Pure leaderboard rules shared by the HTTP routes, the store and the tests.
// Laps are reported by browsers and can be faked. These checks only keep out
// impossible times, broken requests and obvious abuse.
import { difficulties } from '../src/race/difficulty.js'

export const BOARDS = Object.keys(difficulties)
export const PERIODS = ['all', 'week']
export const GEARBOXES = ['automatic', 'manual']
export const INPUTS = ['keyboard', 'controller', 'touch']
// About 4.7% under the fastest valid lap the simulation produces with the
// full slipstream held for a whole lap. See docs/decisions/leaderboard-L6.md
// and tests/unit/leaderboard-floor.test.js.
export const FLOOR_MS = { beginner: 116000, intermediate: 105000, hard: 105000 }
export const CEILING_MS = 20 * 60 * 1000
export const NICKNAME_MAX = 16
const DAY = 86400000

export const isBoard = (value) => typeof value === 'string' && BOARDS.includes(value)

export function checkLap(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'body' }
  const { board, ms, invalid, gearbox, input } = body
  if (!isBoard(board)) return { error: 'board' }
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms > CEILING_MS) return { error: 'time' }
  if (invalid !== false) return { error: 'invalid-lap' }
  if (ms < FLOOR_MS[board]) return { error: 'too-fast' }
  if (!GEARBOXES.includes(gearbox) || !INPUTS.includes(input)) return { error: 'tags' }
  // The player's name travels with each lap, so a rename reaches the board on
  // the next submission. A lap without one is kept private until it has one.
  if (body.nickname == null) return { ok: true, board, ms, gearbox, input }
  const name = checkNickname(body.nickname)
  if (!name.ok) return { error: 'nickname', reason: name.reason }
  return { ok: true, board, ms, gearbox, input, nickname: name.value }
}

// Letters and digits in any script, with single spaces or . _ ' - between
// them. Combining marks follow a letter, at most two in a row.
const shape = /^[\p{L}\p{Nd}](?:[\p{L}\p{M}\p{Nd}]|[ ._'-](?=[\p{L}\p{Nd}]))*$/u
const leet = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' }
// Matched anywhere once spaces and punctuation are removed.
const fragments = [
  'fuck',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'whore',
  'bitch',
  'hitler',
  'molest',
  'pedophil',
  'paedophil',
  'dildo',
  'jizz',
  'wank',
  'pussy',
  'vagina',
  'tranny',
]
// Matched as a whole word (or the whole name), with an optional plural.
// Kept apart from the fragments so names such as Scunthorpe, Yoshitaka,
// Hancock, Ignazio or Essex stay allowed.
const words = new Set([
  'ass',
  'arse',
  'asshole',
  'anal',
  'bastard',
  'chink',
  'cock',
  'coon',
  'cum',
  'cunt',
  'dick',
  'dickhead',
  'dyke',
  'fag',
  'gook',
  'heil',
  'homo',
  'kike',
  'kys',
  'nazi',
  'nonce',
  'penis',
  'porn',
  'rape',
  'rapist',
  'sex',
  'shit',
  'shithead',
  'slag',
  'slut',
  'spaz',
  'spic',
  'tit',
  'twat',
])
// Names that could pass for the game or its staff.
const reserved = new Set([
  'admin',
  'administrator',
  'mod',
  'moderator',
  'official',
  'owner',
  'redline',
  'redlinegp',
  'root',
  'staff',
  'support',
  'system',
])

function blocked(value) {
  const plain = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[0-9]/g, (d) => leet[d] ?? d)
  const tokens = plain.split(/[^a-z]+/).filter(Boolean)
  const squashed = tokens.join('')
  const word = (w) => words.has(w) || (w.endsWith('s') && words.has(w.slice(0, -1)))
  return (
    reserved.has(squashed) ||
    fragments.some((f) => squashed.includes(f)) ||
    word(squashed) ||
    tokens.some(word)
  )
}

// The one name check the leaderboard uses. Lane L8 owns driver names and will
// replace this with its shared validator.
export function checkNickname(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return { reason: 'characters' }
  const value = raw
    .normalize('NFKC')
    .replace(/\p{Zs}+/gu, ' ')
    .replace(/^ | $/g, '')
  const length = [...value].length
  if (length < 2 || length > NICKNAME_MAX) return { reason: 'length' }
  if (!shape.test(value) || /\p{M}{3}/u.test(value)) return { reason: 'characters' }
  if (blocked(value)) return { reason: 'blocked' }
  return { ok: true, value }
}

// Weeks run from Monday 00:00 UTC. 1 January 1970 was a Thursday.
export function weekStart(now) {
  const day = Math.floor(now / DAY)
  return (day - ((day + 3) % 7)) * DAY
}
