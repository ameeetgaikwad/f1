// All-time totals, the same numbers `npm run player-count` and `npm run race-count` print.
export function render(body, { players, races }, kit) {
  if (players == null && races == null) {
    body.append(kit.note('Counting is off. The server has no data volume, or the database is unavailable.'))
    return
  }
  const items = [
    { id: 'players', label: 'Players', value: players, detail: 'Browser profiles that started driving' },
  ]
  if (races) {
    const since = Date.parse(races.since)
    const after = kit.localTime(since)
    const counted = races.solo + races.online
    items.push(
      {
        id: 'races',
        label: 'Races',
        value: races.total,
        detail: [
          races.estimate !== null && `${kit.fmt(races.estimate)} estimated before ${after}, from HTTP logs`,
          `${kit.fmt(counted)} counted since: ${kit.fmt(races.solo)} solo, ${kit.fmt(races.online)} online`,
        ].filter(Boolean),
      },
      {
        id: 'finishes',
        label: 'Finished',
        value: races.soloFinish + races.onlineFinish,
        detail: `${kit.fmt(races.soloFinish)} solo, ${kit.fmt(races.onlineFinish)} online, since ${after}`,
      },
      { id: 'practice', label: 'Practice sessions', value: races.practice, detail: `Since ${after}` },
    )
    body.append(
      kit.tiles(items),
      kit.h(
        'p',
        { class: 'note', 'data-since': races.since },
        `Exact race counting began ${after} (${kit.utcTime(since)}).`,
      ),
    )
  } else {
    body.append(kit.tiles(items), kit.note('Race counting has not started yet.'))
  }
}
