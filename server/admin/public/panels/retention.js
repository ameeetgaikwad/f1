const percent = (n, base) => (n == null || !base ? null : Math.round((1000 * n) / base) / 10)
const rate = (n, base, fmt) => {
  const value = percent(n, base)
  return value == null ? '—' : fmt(value) + '%'
}

function headlines({ days, wau, d1, d7 }, { tiles, fmt }) {
  const today = days.at(-1)
  const tracked = days.slice(-7).filter((d) => d.tracked).length
  const retention = (id, label, { returned, eligible }) => ({
    id,
    label,
    value: percent(returned, eligible),
    detail: eligible ? `${fmt(returned)} of ${fmt(eligible)} returned` : 'Pending',
  })
  const row = tiles([
    {
      id: 'dau',
      label: 'DAU today',
      value: today.new + today.returning,
      detail: `${fmt(today.new)} new · ${fmt(today.returning)} returning`,
    },
    {
      id: 'wau',
      label: 'WAU',
      value: wau,
      detail: tracked < 7 ? `${tracked} of 7 days tracked` : 'Distinct players in the last 7 days',
    },
    retention('d1', 'D1 · Next day', d1),
    retention('d7', 'D7 · Days 2–7', d7),
  ])
  for (const id of ['d1', 'd7']) {
    const value = row.querySelector(`[data-stat="${id}"] .value`)
    if (value.dataset.value) value.append('%')
  }
  return row
}

function activity(days, { h, columns }) {
  return h(
    'article',
    { class: 'chart-card', 'data-chart': 'activity' },
    h(
      'header',
      null,
      h('h3', { text: 'Daily active players' }),
      h('span', { class: 'chart-sum', text: '14 days' }),
    ),
    columns({
      label: 'New and returning players per day in IST',
      series: [
        { key: 'new', label: 'New', tone: 'players' },
        { key: 'returning', label: 'Returning', tone: 'practice' },
      ],
      days: days.map((d) => ({ key: d.day, tracked: d.tracked, values: d })),
    }),
  )
}

function funnel({ days, funnelSince }, { h, fmt, dayLong, note }, state) {
  const rows = h('tbody')
  const table = h(
    'table',
    null,
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        ['Step', 'Players', 'Conversion'].map((text) => h('th', { scope: 'col', text })),
      ),
    ),
    rows,
  )
  const detail = note('')
  const totals = h('dl', { class: 'event-totals' })
  const select = h(
    'select',
    { 'aria-label': 'Funnel day in IST' },
    days
      .filter((d) => d.tracked)
      .reverse()
      .map((d) => h('option', { value: d.day, text: d === days.at(-1) ? 'Today' : dayLong(d.day) })),
  )
  if (days.some((d) => d.tracked && d.day === state.day)) select.value = state.day
  function draw() {
    const d = days.find((d) => d.day === select.value)
    totals.replaceChildren(
      ...[
        ['Page loads', d.visits],
        ['Race starts', d.starts],
        ['Finishes', d.finishes],
      ].map(([label, count]) => h('div', null, h('dt', { text: label }), h('dd', { text: fmt(count) }))),
    )
    table.hidden = !d.funnel
    if (!d.funnel) {
      rows.replaceChildren()
      detail.textContent = funnelSince
        ? 'Earlier conversions are unavailable.'
        : 'Player conversions are unavailable.'
      return
    }
    detail.textContent = 'Each browser counts once per step per IST day. Rates compare consecutive steps.'
    const { visitors, drivers, starters, finishers } = d.funnel
    const steps = [
      ['Visited game', visitors],
      ['Started driving', drivers],
      ['Started a race', starters],
      ['Finished a race', finishers],
    ]
    rows.replaceChildren(
      ...steps.map(([label, count], i) => {
        const meter = h('span', { class: 'step-bar', 'aria-hidden': 'true' })
        meter.style.width = (visitors ? (100 * count) / visitors : 0) + '%'
        return h(
          'tr',
          null,
          h('th', { scope: 'row' }, label, meter),
          h('td', { text: fmt(count) }),
          h('td', { text: i ? rate(count, steps[i - 1][1], fmt) : '—' }),
        )
      }),
    )
  }
  select.addEventListener('change', () => {
    state.day = select.value === days.at(-1).day ? null : select.value
    draw()
  })
  draw()
  return h(
    'article',
    { class: 'chart-card play-funnel' },
    h('header', null, h('h3', { text: 'Play funnel' }), select),
    detail,
    table,
    h('h4', { text: 'All activity including repeats' }),
    totals,
    funnelSince && note(`Funnel tracked since ${funnelSince} IST. The first day is partial.`),
  )
}

function cohorts({ cohorts: items, days }, { h, fmt, dayLong, note }) {
  const today = Date.parse(days.at(-1).day)
  function firstDrive(d) {
    // Both dates are IST calendar keys. UTC parsing keeps the viewer's timezone out of the age.
    const age = (today - Date.parse(d.day)) / 86400000
    return h(
      'th',
      { scope: 'row' },
      dayLong(d.day),
      d.d7 == null && h('span', { class: 'cohort-age', text: age ? `Day ${age}` : 'Today · Day 0' }),
    )
  }
  const cell = (n, base) => {
    if (n == null) return h('td', { class: 'pending', text: 'Pending' })
    const value = h('td', null, rate(n, base, fmt), h('span', { class: 'cohort-count' }, ` (${fmt(n)})`))
    value.style.setProperty('--share', (100 * n) / base + '%')
    return value
  }
  return h(
    'article',
    { class: 'chart-card cohorts' },
    h(
      'header',
      null,
      h('h3', { text: 'New player cohorts' }),
      h('span', { class: 'chart-sum', text: 'Last 14 cohorts' }),
    ),
    note(
      'Day 0 is the first drive. D1 counts a return the next day. D7 counts a return on any of days 2–7. Pending rows join each average when that period ends.',
    ),
    items.length
      ? h(
          'table',
          null,
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              ['First drive', 'New', 'D1', 'D7'].map((text) => h('th', { scope: 'col', text })),
            ),
          ),
          h(
            'tbody',
            null,
            items.map((d) =>
              h(
                'tr',
                { 'data-cohort': d.day },
                firstDrive(d),
                h('td', { text: fmt(d.new) }),
                cell(d.d1, d.new),
                cell(d.d7, d.new),
              ),
            ),
          ),
        )
      : note('The first new player will start a cohort.'),
  )
}

export function render(body, data, kit, state) {
  if (!data) return body.append(kit.note('Retention is unavailable.'))
  body.append(
    kit.note(
      `Tracking since ${data.since} IST. The first day is partial. Earlier driving history is unavailable.`,
    ),
    headlines(data, kit),
    kit.h('div', { class: 'chart-grid' }, activity(data.days, kit), funnel(data, kit, state)),
    cohorts(data, kit),
  )
  if (data.days.at(-1).visits == null) body.append(kit.note('Visit and race counts are unavailable.'))
}
