import { Worker } from 'node:worker_threads'
import { registerPanel } from '../registry.js'
import { dataFile, listEntries, sharedStore } from '../../leaderboard-store.js'
import { lapTime } from '../../../src/ui/leaderboard-view.js'

// One read at a time, so fast typing or several tabs never use more than one
// core beside the races. A failed read resolves to null.
let last = Promise.resolve()
function page(options) {
  return (last = last.then(
    () =>
      new Promise((resolve) => {
        const reader = new Worker(new URL('../../leaderboard-reader.js', import.meta.url), {
          workerData: { file: dataFile, ...options },
        })
        reader.once('message', resolve)
        reader.once('error', () => resolve(null))
        reader.once('exit', () => resolve(null))
      }),
  ))
}

const view = ({ id, board, nickname, ms, gearbox, input, at, hidden }) => ({
  id,
  board,
  nickname,
  lap: lapTime(ms),
  gearbox,
  input,
  at,
  hidden,
})

registerPanel({
  id: 'leaderboard',
  title: 'Leaderboard',
  order: 700,
  // Keep the list still while the owner is choosing an entry.
  refresh: 0,
  async data({ file, query }) {
    // The shared store can only serve an admin handler for that same database.
    if (!file || file !== dataFile) return { entries: null }
    try {
      // A dashboard tab opened before paging shipped expects every entry.
      if (!query) return { entries: listEntries().map(view) }
      // The first use creates the tables that the reader needs.
      if (!sharedStore()) return { entries: null }
      const visibility = query.get('visibility')
      const found = await page({
        board: query.get('board') || undefined,
        hidden: visibility === 'hidden' ? true : visibility === 'visible' ? false : undefined,
        search: (query.get('search') ?? '').trim(),
        start: Math.max(0, Math.trunc(Number(query.get('start'))) || 0),
      })
      return found ? { ...found, entries: found.entries.map(view), query: String(query) } : { entries: null }
    } catch {
      return { entries: null }
    }
  },
})
