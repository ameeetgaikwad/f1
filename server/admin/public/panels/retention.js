const percent = (n, base) => (n == null || !base ? null : Math.round((1000 * n) / base) / 10)
const rate = (n, base, fmt) => {
  const value = percent(n, base)
  return value == null ? '—' : fmt(value) + '%'
}

function headlines({ days, wau, d1, d7 }, { tiles, fmt }) {
  const today = days.at(-1)
  const retention = (id, label, { returned, eligible }) => ({
    id,
    label,
    value: percent(returned, eligible),
    detail: eligible ? `${fmt(returned)} of ${fmt(eligible)} eligible players` : 'Waiting for a full window',
  })
  const row = tiles([
    {
      id: 'dau',
      label: 'DAU today',
      value: today.new + today.returning,
      detail: `${fmt(today.new)} new · ${fmt(today.returning)} returning`,
    },
    { id: 'wau', label: 'WAU', value: wau, detail: 'Distinct players in the last 7 days' },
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

function funnel(days, { h, fmt, dayLong, note }, state) {
  const rows = h('tbody')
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
    const steps = [
      ['Visits', d.visits],
      ['Started driving', d.new + d.returning],
      ['Started a race', d.starts],
      ['Finished a race', d.finishes],
    ]
    const max = Math.max(1, ...steps.map(([, n]) => n))
    rows.replaceChildren(
      ...steps.map(([label, count], i) => {
        const meter = h('span', { class: 'step-bar', 'aria-hidden': 'true' })
        meter.style.width = (100 * count) / max + '%'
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
    h(
      'table',
      null,
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          ['Step', 'Count', 'Conversion'].map((text) => h('th', { scope: 'col', text })),
        ),
      ),
      rows,
    ),
    note(
      'Each rate compares the count with the previous step. Visits count page loads, drivers count once a day and races count each solo start or online room. Rates can exceed 100%.',
    ),
  )
}

function cohorts(items, { h, fmt, dayLong, note }) {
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
      'Grouped by first drive. D1 counts a return the next day. D7 counts a return on any of days 2–7. Overall rates include all players with a complete window.',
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
                h('th', { scope: 'row', text: dayLong(d.day) }),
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
  if (!data) return body.append(kit.note('Retention is unavailable. Check the data volume and database.'))
  body.append(
    kit.note(`Tracking since ${data.since} · Days follow India Standard Time (UTC+5:30).`),
    headlines(data, kit),
    kit.h('div', { class: 'chart-grid' }, activity(data.days, kit), funnel(data.days, kit, state)),
    cohorts(data.cohorts, kit),
  )
  if (data.days.at(-1).visits == null) body.append(kit.note('Visit and race counts are unavailable.'))
}
