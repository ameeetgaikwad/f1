// The rank line on the results screen and the pause menu, and the nickname
// form. Shown only when the driver is not driving.
import { boardName, escape, lapTime, rankText } from './leaderboard-view.js'

const reasons = {
  length: 'Use 2 to 16 characters.',
  characters: "Use letters, numbers, spaces and . _ ' - only.",
  blocked: 'Please choose a different nickname.',
  storage: 'Ranking laps needs site storage in this browser.',
  offline: 'The leaderboard is unavailable. Try again later.',
}
export const nicknameError = (reason) => reasons[reason] ?? reasons.offline

export const nicknameForm = ({ prompt = '', label = 'Nickname', value = '', button = 'Rank lap' }) =>
  `<form class="board-name" data-board-name novalidate>
    ${prompt ? `<p id="board-prompt">${prompt}</p>` : ''}
    <label for="board-nickname">${label}</label>
    <div><input id="board-nickname" name="nickname" value="${escape(value)}" maxlength="16" autocomplete="nickname"
      autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="2 to 16 characters"
      aria-describedby="${prompt ? 'board-prompt ' : ''}board-note"><button type="submit">${button}</button></div>
    <small class="board-error" role="alert"></small>
    <small id="board-note">Shown publicly with your lap time, gearbox, input and date.</small>
  </form>`

export function rankPanel(outcome, board) {
  if (!outcome) return ''
  const time = `<b>${lapTime(outcome.ms)}</b>`
  const name = boardName(board)
  const result = outcome.result
  switch (outcome.state) {
    case 'sending':
      return `<p>Ranking your ${time} lap on ${name}…</p>`
    case 'needs-name':
      return nicknameForm({
        prompt: `Your ${time} lap${result?.rank ? ` would be <b>P${result.rank}</b>` : ''} on ${name}. Choose a nickname to show it on the leaderboard.`,
      })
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
      return `<p>${reasons.storage}</p>`
  }
  return ''
}
