// New players, races, finishes and practice per local day, from half-hour slots.
const charts = [
  {
    id: 'races',
    title: 'Races',
    series: [
      { key: 'races.solo', label: 'Solo', tone: 'solo' },
      { key: 'races.online', label: 'Online', tone: 'online' },
    ],
  },
  {
    id: 'players',
    title: 'New players',
    series: [{ key: 'players', label: 'New players', tone: 'players' }],
  },
  {
    id: 'finishes',
    title: 'Finishes',
    series: [
      { key: 'races.solo-finish', label: 'Solo', tone: 'solo' },
      { key: 'races.online-finish', label: 'Online', tone: 'online' },
    ],
  },
  {
    id: 'practice',
    title: 'Practice sessions',
    series: [{ key: 'races.practice', label: 'Practice', tone: 'practice' }],
  },
]

export function render(body, { now, since, series }, kit, state) {
  if (!series) {
    body.append(
      kit.note('Trend tracking is off. The server has no data volume, or the database is unavailable.'),
    )
    return
  }
  state.range ??= 14
  const zone = kit.timeZone
  const first = kit.dayKey(since, zone)
  const daily = Object.fromEntries(
    Object.entries(series).map(([metric, rows]) => [metric, kit.byDay(metric, rows, zone)]),
  )
  const grid = kit.h('div', { class: 'chart-grid' })
  function draw() {
    const keys = kit.lastDays(state.range, now, zone)
    grid.replaceChildren(
      ...charts.map((chart) => {
        const days = keys.map((key) => ({
          key,
          tracked: key >= first,
          values: Object.fromEntries(chart.series.map((s) => [s.key, daily[s.key]?.[key] ?? 0])),
        }))
        const sum = days.reduce(
          (total, d) => total + chart.series.reduce((t, s) => t + d.values[s.key], 0),
          0,
        )
        return kit.h(
          'article',
          { class: 'chart-card', 'data-chart': chart.id },
          kit.h(
            'header',
            null,
            kit.h('h3', { text: chart.title }),
            kit.h('p', { class: 'chart-sum' }, kit.h('b', { text: kit.fmt(sum) }), ` in ${state.range} days`),
          ),
          kit.columns({
            label: `${chart.title} per day, last ${state.range} days`,
            series: chart.series,
            days,
          }),
        )
      }),
    )
  }
  draw()
  body.append(
    kit.choice({
      label: 'Days shown',
      value: state.range,
      options: [
        { value: 14, label: '14 days' },
        { value: 30, label: '30 days' },
      ],
      onChange(value) {
        state.range = value
        draw()
      },
    }),
    grid,
    kit.note(`Daily tracking began ${kit.localTime(since)}. Earlier days show as not tracked.`),
  )
}
