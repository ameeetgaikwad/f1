// Only shown on results, pause or the board, never while driving.
import { boardName, lapTime, rankText } from './leaderboard-view.js'

export function rankPanel(outcome, board) {
  if (!outcome) return ''
  const time = `<b>${lapTime(outcome.ms)}</b>`
  const name = boardName(board)
  const result = outcome.result
  switch (outcome.state) {
    case 'sending':
      return `<p>Ranking your ${time} lap on ${name}…</p>`
    case 'needs-name':
      return `<p>Choose a driver name to rank your ${time} lap on ${name}.</p><button class="board-retry" data-a="board-name">Rank lap</button>`
    case 'ranked':
      if (result?.rank == null) return `<p>Lap saved · ${time}</p>`
      if (result.improved) return `<p><strong>New personal best</strong> ${time} · ${rankText(result)}</p>`
      if (result.week?.improved)
        return `<p><strong>Best lap this week</strong> ${time} · ${rankText(result)}</p>`
      return `<p>Your ${name} best ${lapTime(result.best)} · ${rankText(result)}</p>`
    case 'rejected':
      return `<p>This ${time} lap can’t be ranked.</p>`
    case 'offline':
      return `<p>Leaderboard unavailable. Your ${time} lap is saved on this device.</p><button class="board-retry" data-a="board-retry">Try again</button>`
    case 'storage':
      return '<p>Ranking laps needs site storage in this browser.</p>'
  }
  return ''
}
