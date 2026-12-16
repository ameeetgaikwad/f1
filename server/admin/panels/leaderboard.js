import { registerPanel } from '../registry.js'
import { listEntries } from '../../leaderboard-store.js'
import { lapTime } from '../../../src/ui/leaderboard-view.js'

registerPanel({
  id: 'leaderboard',
  title: 'Leaderboard',
  order: 700,
  // Keep the list still while the owner is choosing an entry.
  refresh: 0,
  data() {
    try {
      const entries = listEntries().map(({ id, board, nickname, ms, gearbox, input, at, hidden }) => ({
        id,
        board,
        nickname,
        lap: lapTime(ms),
        gearbox,
        input,
        at,
        hidden,
      }))
      return { entries }
    } catch {
      return { entries: null }
    }
  },
})
