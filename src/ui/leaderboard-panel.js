import { boardName, escape, lapTime, rankText } from './leaderboard-view.js'
import { currentLapWarning, lapWarningText } from './lap-warning.js'

function recorded({ result, ms }) {
  // A retry can confirm an earlier upload whose response never arrived.
  return result.improved || result.week?.improved || result.week?.best === ms
}

// The last crossing and the fastest lap awaiting a rank can be different.
// Keep the driver's lap time on screen even when no request was needed.
export function lapFeedback(car, outcome, qualifying = false) {
  const ms = Math.round((qualifying ? car.qualifying?.time || car.last : car.last) * 1000)
  const lap = qualifying ? 'Qualifying' : 'Lap ' + (car.finish ? car.lap : car.lap - 1)
  const prefix = `${lap} · ${lapTime(ms)} · `
  if (car.lastLapIssue) return prefix + lapWarningText(car.lastLapIssue)
  if (!outcome) return prefix + 'Rank unconfirmed'
  if (outcome.ms < ms && outcome.state !== 'rejected')
    return prefix + 'Not ranked · Faster lap ' + lapTime(outcome.ms)
  const { state, result } = outcome
  if (state === 'ranked') {
    if (!recorded(outcome)) return prefix + 'Best unchanged'
    return prefix + (result.rank ? 'Recorded · ' + rankText(result) : 'Saved · Not publicly listed')
  }
  const text = {
    sending: 'Uploading…',
    'needs-name': 'Saved · Choose a name to rank',
    pending: 'Saved · Upload pending',
    offline: 'Upload failed · Saved for retry',
    storage: 'Storage blocked · Not ranked',
    rejected: 'Rejected · Not ranked',
  }
  return prefix + (state === 'unchanged' ? 'Weekly best unchanged' : text[state] || 'Rank unconfirmed')
}

// Only shown on results, pause or the board, never while driving.
export function rankPanel(outcome, board, car, finished = !!car) {
  const name = boardName(board)
  const issue = car?.lastLapIssue
  const time =
    car?.last && !car.resultBot && issue !== 'substitute' ? `<b>${lapTime(car.last * 1000)}</b>` : ''
  const noLap = finished && !car?.validLap && !car?.qualifying?.time
  let notice = ''
  if (car && !finished && car.invalid) notice = `<p>${currentLapWarning(car) || 'This lap is invalid.'}</p>`
  if (noLap) {
    const reasons = {
      'off-track': 'All four tyres crossed the track limits. Keep one tyre on the asphalt and avoid Recover.',
      recovery: 'Ranked laps must stay within track limits. Using Recover invalidated this lap.',
      substitute: 'The AI finished this lap.',
      partial: 'The car crossed the start line before GO.',
    }
    const why = reasons[issue] || 'Stay within track limits for a full lap without using Recover.'
    notice += `<p>No valid lap for the ${name} leaderboard. ${time ? time + ' · ' : ''}${why}</p>`
  } else if (issue === 'substitute') {
    notice += '<p>The AI finished the last lap. Only your own laps can rank.</p>'
  } else if (time && issue) {
    const why =
      issue === 'off-track'
        ? 'All four tyres went off track on the last lap.'
        : issue === 'recovery'
          ? 'Last lap invalid. Recover was used.'
          : lapWarningText(issue)
    notice += `<p>${time} · ${why} That lap won’t rank.</p>`
  } else if (time && outcome?.ms < Math.round(car.last * 1000) && outcome.state !== 'rejected') {
    notice += `<p>Last lap ${time} · Not ranked because you have a faster lap.</p>`
  } else if (time && !outcome && car.validLap && finished) {
    notice += `<p>${time} · Upload unconfirmed. Check the ${name} leaderboard.</p>`
  }
  return notice + (outcome ? report(outcome, name) : '')
}

function report(outcome, name) {
  const time = `<b>${lapTime(outcome.ms)}</b>`
  const result = outcome.result
  const retry = '<button class="board-retry" data-a="board-retry">Try again</button>'
  switch (outcome.state) {
    case 'sending':
      return `<p>Uploading ${time} to the ${name} leaderboard…</p>`
    case 'needs-name':
      return `<p>${time} saved on this device. Choose a driver name to rank it on ${name}.</p><button class="board-retry" data-a="board-name">Rank lap</button>`
    case 'pending':
      return `<p>Your ${time} lap on ${name} is waiting to be ranked.</p>${retry}`
    case 'cleared':
      return `<p>No pending lap for ${name} this week on this device. Check the leaderboard or set another valid lap.</p>`
    case 'unchanged':
      return `<p>Your ${name} best this week is still ${time}. Only a faster lap updates it.</p>`
    case 'ranked': {
      const by = outcome.nickname ? ` as <bdi>${escape(outcome.nickname)}</bdi>` : ''
      if (!recorded(outcome))
        return `<p>${time} · ${name} best unchanged. This week’s best is ${lapTime(result.week.best)}.</p>`
      if (result.rank == null)
        return `<p>Saved${by} · ${time} on ${name}. This entry isn’t publicly listed.</p>`
      const label = result.improved ? 'New personal best' : 'Best lap this week'
      return `<p>Recorded${by}</p><p><strong>${label}</strong> ${time} · ${rankText(result)}</p>`
    }
    case 'rejected': {
      const reason =
        outcome.error === 'too-fast'
          ? 'It’s below the minimum lap time.'
          : outcome.error === 'time'
            ? 'It’s outside the allowed time range.'
            : 'The leaderboard rejected it.'
      return `<p>This ${time} lap on ${name} can’t be ranked. ${reason}</p>`
    }
    case 'offline':
      return `<p>Leaderboard unavailable. ${name} upload failed. ${time} is saved on this device.</p>${retry}`
    case 'storage':
      return `<p>${time} · ${name} lap not uploaded. Allow site storage to rank laps.</p>`
    case 'unconfirmed':
      return `<p>${time} · Upload unconfirmed. No saved retry on this device. Check the ${name} leaderboard.</p>`
  }
  return ''
}
