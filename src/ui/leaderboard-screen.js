// In-game Leaderboard screen. Loaded on demand from the main menu.
import {
  boardName,
  boardTable,
  boards,
  escape,
  periodName,
  unavailable,
  weekLabel,
} from './leaderboard-view.js'
import { nicknameForm } from './leaderboard-panel.js'

const tabs = (label, items, current) =>
  `<div class="board-tabs" data-pad-choice role="group" aria-label="${label}">${items
    .map(([id, text]) => `<button data-a="lb-${id}" aria-pressed="${id === current}">${text}</button>`)
    .join('')}</div>`

export function rows({ board, period, view }) {
  if (view === undefined) return '<p class="lb-empty" role="status">Loading lap times…</p>'
  if (!view) return unavailable
  const meta = `${view.total} ranked driver${view.total === 1 ? '' : 's'}${period === 'week' ? ' · ' + weekLabel(Date.parse(view.week)) : ''}`
  return `<p class="board-meta">${meta}</p>${boardTable({ ...view, board, period })}`
}

export function own({ view, nickname }) {
  if (nickname)
    return nicknameForm({
      prompt: `Racing as <b dir="auto">${escape(nickname)}</b>. Change your nickname on every board:`,
      value: nickname,
      button: 'Change',
    })
  if (view?.you && view.you.nickname == null)
    return nicknameForm({ prompt: 'Choose a nickname to show your laps on the leaderboard.' })
  return '<p class="board-hint">Drive a valid lap in any mode to set a time. Your first ranked lap asks for a nickname.</p>'
}

export function render({ board, period, view, nickname }) {
  return {
    header: `<h1>Leaderboard</h1>${tabs(
      'Difficulty',
      boards.map((b) => [b, boardName(b)]),
      board,
    )}${tabs(
      'Period',
      Object.entries(periodName).map(([p, text]) => [p, text]),
      period,
    )}`,
    body: `<div id="board-rows">${rows({ board, period, view })}</div>
      <div id="board-own">${own({ view, nickname })}</div>
      <p class="board-share"><a href="/leaderboard?board=${board}&amp;period=${period}" target="_blank" rel="noopener">Open the shareable leaderboard</a></p>`,
  }
}
