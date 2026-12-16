// What is happening right now. Rooms and sockets come from server memory,
// players on the site from the game tabs' presence beats, and today's races
// and peaks from half-hour slots grouped into this device's day.
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

export function render(body, d, kit) {
  const { h, fmt } = kit
  const zone = kit.timeZone
  const today = kit.dayKey(d.now, zone)
  const tracked = d.series != null
  const daily = (metric) => (tracked ? (kit.byDay(metric, d.series[metric], zone)[today] ?? 0) : null)
  // The start of today's busiest half hour for a `peak.` metric.
  const busiest = (metric) => {
    let best = null
    for (const [start, value] of d.series?.[metric] ?? [])
      if (kit.dayKey(start, zone) === today && (!best || value > best[1])) best = [start, value]
    return best
  }
  // A number the tests and screen readers can find by name.
  const count = (id, value, label) =>
    h(
      'span',
      { class: 'count', 'data-count': id, 'data-value': value },
      h('b', { text: fmt(value) }),
      ` ${label}`,
    )
  const parts = (...items) => h('span', { class: 'parts' }, items)

  const open = d.rooms.lobby + d.rooms.racing + d.rooms.results
  const racesToday = tracked ? daily('races.solo') + daily('races.online') : null
  const recent = d.recent.solo + d.recent.online
  // The current count is part of today even before the next sample stores it.
  const peakNow = tracked ? Math.max(daily('peak.connections'), d.connected) : null
  const sitePeak = tracked ? Math.max(daily('peak.site'), d.site.total) : null
  const busy = busiest('peak.connections')
  const young = d.now - d.started < d.recentMinutes * 60000

  body.append(
    h(
      'p',
      { class: 'live-status' },
      h('span', { class: 'live-dot', 'aria-hidden': 'true' }),
      'Updates every 10 seconds while this tab is visible',
    ),
    kit.tiles([
      {
        id: 'site',
        label: 'Players on the site now',
        value: d.site.total,
        detail: [
          parts(
            count('site-solo', d.site.solo, 'driving solo'),
            count('site-online', d.site.online, 'online'),
          ),
          `Estimated from visible race and practice tabs in the last ${d.window} seconds`,
        ],
      },
      {
        id: 'racing',
        label: 'Races in progress',
        value: d.rooms.racing,
        detail: [
          parts(count('drivers', d.drivers, d.drivers === 1 ? 'human driving' : 'humans driving')),
          d.held > 0 &&
            parts(
              count(
                'held',
                d.held,
                d.held === 1 ? 'seat held for a reconnect' : 'seats held for a reconnect',
              ),
            ),
          'Online races, including qualifying',
        ].filter(Boolean),
      },
      {
        id: 'connected',
        label: 'Online players',
        value: d.connected,
        detail: [
          parts(
            count('people-lobby', d.people.lobby, 'in lobbies'),
            count('people-racing', d.people.racing, 'in races'),
            count('people-results', d.people.results, 'viewing results'),
          ),
          'All open game connections, including players joining a room',
        ],
      },
      {
        id: 'rooms',
        label: 'Open rooms',
        value: open,
        detail: parts(
          count('lobby', d.rooms.lobby, 'in the lobby'),
          count('rooms-racing', d.rooms.racing, 'racing'),
          count('results', d.rooms.results, 'showing results'),
        ),
      },
      {
        id: 'started',
        label: 'Races started today',
        value: racesToday,
        detail: [
          parts(
            count('recent', recent, `in the last ${d.recentMinutes} min`),
            `(${fmt(d.recent.solo)} solo, ${fmt(d.recent.online)} online)`,
          ),
          young
            ? `Recent starts since the server restarted at ${clock.format(d.started)}`
            : tracked
              ? 'Solo and online. Practice not included.'
              : 'Daily counts unavailable',
        ],
      },
      {
        id: 'peak',
        label: 'Today’s peak',
        value: peakNow,
        detail: tracked
          ? [
              busy && busy[1] >= peakNow
                ? `Concurrent connections in the half hour starting at ${clock.format(busy[0])}`
                : 'Online players at once',
              parts(
                count('site-peak', sitePeak, sitePeak === 1 ? 'active tab at peak' : 'active tabs at peak'),
              ),
            ]
          : 'Daily peaks unavailable',
      },
    ]),
  )
}
