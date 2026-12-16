// Traffic and health from Railway's HTTP logs. The server sends counts,
// shares and response times only: no addresses, user agents or raw paths.

// The edge identifies the Railway location that handled the request.
const place = (region) => (region === 'unknown' ? 'Unknown' : region)

export function share(part, whole) {
  if (!whole) return '—'
  const value = (part / whole) * 100
  if (value === 0) return '0%'
  if (value < 0.1) return '<0.1%'
  return `${Number(value.toFixed(1))}%`
}
const count = (kit, value, noun) => `${kit.fmt(value)} ${noun}${value === 1 ? '' : 's'}`
const millis = (kit, value) => (value == null ? '—' : `${kit.fmt(value)} ms`)

function tile(kit, { id, label, value, text, detail }) {
  return kit.h(
    'div',
    { class: 'tile', 'data-stat': id },
    kit.h('dt', { text: label }),
    kit.h('dd', { class: 'value', 'data-value': value ?? '', text }),
    [detail ?? []].flat().map((line) => kit.h('dd', { class: 'detail' }, line)),
  )
}

function tiles(kit, t, span) {
  const week = span === 'week'
  return kit.h(
    'dl',
    { class: 'tiles traffic-tiles' },
    tile(kit, {
      id: 'visits',
      label: 'Visits',
      value: t.visits,
      text: kit.fmt(t.visits),
      detail:
        t.botPageLoads == null
          ? 'Saved browser visits'
          : `${count(kit, t.botPageLoads, 'automated page load')} excluded`,
    }),
    tile(kit, {
      id: 'visitors',
      label: 'Unique visitors',
      value: t.visitors,
      text: kit.fmt(t.visitors),
      detail: week ? 'Distinct addresses across 7 days' : 'Distinct addresses on this day',
    }),
    tile(kit, {
      id: 'requests',
      label: 'Requests',
      value: t.requests,
      text: kit.fmt(t.requests),
      detail: 'All traffic at Railway’s edge',
    }),
    tile(kit, {
      id: 'probes',
      label: 'Other paths',
      value: t.probes,
      text: kit.fmt(t.probes),
      detail: 'Includes automated probes',
    }),
    tile(kit, {
      id: 'server-errors',
      label: 'Server errors',
      value: t.serverErrors,
      text: share(t.serverErrors, t.requests),
      detail: `${kit.fmt(t.serverErrors)} answered 5xx`,
    }),
    tile(kit, {
      id: 'client-errors',
      label: 'Client errors',
      value: t.clientErrors,
      text: share(t.clientErrors, t.requests),
      detail: `${kit.fmt(t.clientErrors)} answered 4xx, ${kit.fmt(t.appClientErrors)} of them on game routes`,
    }),
    tile(kit, {
      id: 'p50',
      label: 'Median response',
      value: t.p50,
      text: millis(kit, t.p50),
      detail: t.timed == null ? 'p50 at Railway’s edge' : `p50 of ${count(kit, t.timed, 'timed request')}`,
    }),
    tile(kit, {
      id: 'p95',
      label: '95th percentile',
      value: t.p95,
      text: millis(kit, t.p95),
      detail: 'p95, total time at Railway’s edge',
    }),
  )
}

// A ranked list with proportional bars. Rows: { key, label, sub, value, kind }.
function bars(kit, { id, title, summary, rows, total }) {
  const top = Math.max(1, ...rows.map((r) => r.value))
  return kit.h(
    'article',
    { class: 'chart-card traffic-list', 'data-list': id },
    kit.h('header', null, kit.h('h3', { text: title }), kit.h('p', { class: 'chart-sum', text: summary })),
    rows.length
      ? kit.h(
          'ol',
          { class: 'bars' },
          rows.map((r) => {
            const fill = kit.h('span', { class: 'bar-fill' })
            fill.style.width = `${Math.max(1.5, (r.value / top) * 100)}%`
            return kit.h(
              'li',
              { class: `bar-row${r.kind ? ` is-${r.kind}` : ''}`, 'data-key': r.key, 'data-count': r.value },
              kit.h('span', { class: 'bar-label' }, r.label, r.sub && kit.h('small', { text: r.sub })),
              kit.h(
                'span',
                { class: 'bar-value' },
                kit.h('b', { text: kit.fmt(r.value) }),
                ` ${share(r.value, total)}`,
              ),
              kit.h('span', { class: 'bar-track', 'aria-hidden': 'true' }, fill),
            )
          }),
        )
      : kit.note('No requests yet.'),
  )
}

function regions(kit, t) {
  const rows = t.regions.map((r) => ({
    key: r.region,
    label: place(r.region),
    sub: count(kit, r.visits, 'visit'),
    value: r.requests,
  }))
  return bars(kit, {
    id: 'regions',
    title: 'Edge regions',
    summary: `${rows.length} ${rows.length === 1 ? 'region' : 'regions'}`,
    rows,
    total: t.requests,
  })
}

function paths(kit, t) {
  const rows = t.paths.map((p) => ({ key: p.route, label: p.route, value: p.requests }))
  if (t.otherRoutes)
    rows.push({ key: 'other routes', label: 'Other game routes', value: t.otherRoutes, kind: 'rest' })
  if (t.probes) rows.push({ key: 'probes', label: 'Other (probes)', value: t.probes, kind: 'probes' })
  return bars(kit, {
    id: 'paths',
    title: 'Top paths',
    summary: count(kit, t.requests, 'request'),
    rows,
    total: t.requests,
  })
}

// A partial live day must not replace complete counts saved before a restart.
export function dailyRows(data) {
  const rows = new Map((data.history ?? []).map((d) => [d.day, d]))
  for (const d of data.days ?? []) if (!d.partial || (d.requests && !rows.has(d.day))) rows.set(d.day, d)
  return rows
}

function daily(kit, data, state) {
  const byDay = dailyRows(data)
  const keys = kit.lastDays(state.range, data.days ? data.asOf : Date.now(), data.zone)
  const days = keys.map((key) => ({
    key,
    tracked: byDay.has(key),
    values: { visits: byDay.get(key)?.visits ?? 0 },
  }))
  const total = days.reduce((sum, d) => sum + d.values.visits, 0)
  const table = kit.h(
    'table',
    { class: 'traffic-days' },
    kit.h('caption', { class: 'visually-hidden', text: `Traffic per day, last ${state.range} days` }),
    kit.h(
      'thead',
      null,
      kit.h(
        'tr',
        null,
        ['Day', 'Visits', 'Unique', 'Requests', '5xx', '4xx', 'p50 (ms)', 'p95 (ms)'].map((label) =>
          kit.h('th', { scope: 'col', text: label }),
        ),
      ),
    ),
    kit.h(
      'tbody',
      null,
      [...keys].reverse().map((key) => {
        const d = byDay.get(key)
        if (!d)
          return kit.h(
            'tr',
            { 'data-day': key, class: 'untracked' },
            kit.h('th', { scope: 'row', text: kit.dayLong(key) }),
            kit.h('td', { colspan: 7, text: 'Not tracked' }),
          )
        return kit.h(
          'tr',
          { 'data-day': key, ...(d.partial && { class: 'partial' }) },
          kit.h('th', { scope: 'row' }, kit.dayLong(key), d.partial && kit.h('small', { text: ' partial' })),
          kit.h('td', { 'data-field': 'visits', text: kit.fmt(d.visits) }),
          kit.h('td', { 'data-field': 'visitors', text: kit.fmt(d.visitors) }),
          kit.h('td', { 'data-field': 'requests', text: kit.fmt(d.requests) }),
          kit.h('td', { 'data-field': 'server-errors', text: share(d.serverErrors, d.requests) }),
          kit.h('td', { 'data-field': 'client-errors', text: share(d.clientErrors, d.requests) }),
          kit.h('td', { 'data-field': 'p50', text: d.p50 == null ? '—' : kit.fmt(d.p50) }),
          kit.h('td', { 'data-field': 'p95', text: d.p95 == null ? '—' : kit.fmt(d.p95) }),
        )
      }),
    ),
  )
  const plot = kit.columns({
    label: `Visits per day, last ${state.range} days`,
    series: [{ key: 'visits', label: 'Visits', tone: 'online' }],
    days,
  })
  // One accessible table covering both visits and health.
  plot.querySelector('.table-view').remove()
  return kit.h(
    'article',
    { class: 'chart-card traffic-daily', 'data-chart': 'visits' },
    kit.h(
      'header',
      null,
      kit.h('h3', { text: 'Visits per day' }),
      kit.h('p', { class: 'chart-sum' }, kit.h('b', { text: kit.fmt(total) }), ' recorded'),
    ),
    plot,
    kit.h('p', { class: 'traffic-scroll-hint', text: 'Scroll the table sideways for response times.' }),
    kit.h(
      'div',
      {
        class: 'table-scroll table-view',
        tabindex: 0,
        role: 'region',
        'aria-label': 'Daily traffic and response times',
      },
      table,
    ),
  )
}

function setup(body, data, kit) {
  const n = data.names ?? {}
  const strong = (text) => kit.h('strong', { text })
  const code = (text) => kit.h('code', { text })
  body.append(
    kit.h(
      'div',
      { class: 'traffic traffic-setup', 'data-traffic-state': 'setup' },
      kit.h('h3', { text: 'Connect Railway logs' }),
      kit.h(
        'p',
        null,
        'This panel reads the site’s HTTP logs from Railway. It needs a token, and the token stays on the server.',
      ),
      kit.h(
        'ol',
        { class: 'steps' },
        kit.h(
          'li',
          null,
          'In Railway, open the ',
          strong(n.project ?? 'game’s'),
          ' project, then ',
          strong('Settings → Tokens'),
          '. Create a ',
          strong('project token'),
          ' for the ',
          strong(n.environment ?? 'production'),
          ' environment.',
        ),
        kit.h(
          'li',
          null,
          'Open the ',
          strong(n.service ?? 'game'),
          ' service, then ',
          strong('Variables'),
          '. Add ',
          code(data.variable),
          ' with the token as its value. Deploy the change.',
        ),
        kit.h('li', null, 'Reopen this page. The first read of the last 7 days takes a few seconds.'),
      ),
      kit.note(
        `If Railway denies log access, use a workspace token from railway.com/account/tokens in the same variable. Only aggregate data reaches this page.`,
      ),
    ),
  )
}

export function render(body, data, kit, state) {
  if (data.status === 'setup') return setup(body, data, kit)
  const root = kit.h('div', { class: 'traffic', 'data-traffic-state': data.status })
  body.append(root)
  state.range ??= 14
  if (data.error) {
    const when = data.lastGood
      ? `Last successful read on ${kit.localTime(data.lastGood)}.`
      : 'No successful read yet.'
    const retry = data.error.retryAt ? ` Next try after ${kit.localTime(data.error.retryAt)}.` : ''
    root.append(
      kit.h(
        'div',
        { class: 'traffic-alert', role: 'alert', 'data-error': data.error.code },
        kit.h('strong', { text: 'Couldn’t read Railway logs.' }),
        ` ${data.error.message} ${when}${retry}`,
        data.lastGood && kit.h('span', { class: 'visually-hidden', 'data-last-good': data.lastGood }),
      ),
    )
  }
  if (!data.week) {
    if (data.history?.length) root.append(daily(kit, data, state))
    return
  }
  if (data.partial)
    root.append(
      kit.note(
        data.truncated
          ? 'Partial totals. The request limit was reached.'
          : 'Partial totals. Older logs are still loading.',
      ),
    )
  state.span ??= 'week'
  if (!data.days.some((d) => d.day === state.span) && state.span !== 'today') state.span = 'week'
  const view = kit.h('div', { class: 'traffic-view' })
  const chart = kit.h('div', { class: 'traffic-chart' })
  const dates = dailyRows(data)
  function drawView() {
    const t =
      state.span === 'week' ? data.week : dates.get(state.span === 'today' ? data.today.day : state.span)
    if (!t) {
      view.replaceChildren(kit.note('No logs available for this day yet.'))
      return
    }
    view.replaceChildren(
      tiles(kit, t, state.span),
      t.paths
        ? kit.h('div', { class: 'chart-grid traffic-lists' }, regions(kit, t), paths(kit, t))
        : kit.note('Showing saved daily totals. The region and path breakdown is incomplete.'),
    )
  }
  function drawChart() {
    chart.replaceChildren(daily(kit, data, state))
  }
  drawView()
  drawChart()
  const select = kit.h('select', {
    'aria-label': 'View a single day',
    onchange() {
      state.span = select.value
      drawView()
      drawControls()
    },
  })
  for (const d of data.days.slice(0, -1).reverse())
    select.append(kit.h('option', { value: d.day, text: kit.dayLong(d.day) }))
  const controls = kit.h('div', { class: 'traffic-controls' })
  function drawControls() {
    const single = !['today', 'week'].includes(state.span)
    if (single) select.value = state.span
    controls.replaceChildren(
      kit.choice({
        label: 'Period',
        value: single ? 'day' : state.span,
        options: [
          { value: 'today', label: 'Today' },
          { value: 'week', label: 'Last 7 days' },
          { value: 'day', label: 'By day' },
        ],
        onChange(value) {
          state.span = value === 'day' ? select.value : value
          drawView()
          drawControls()
          if (value === 'day') select.focus()
          else controls.querySelector('[aria-pressed="true"]').focus({ preventScroll: true })
        },
      }),
    )
    if (single) controls.append(select)
  }
  drawControls()
  root.append(
    controls,
    view,
    kit.choice({
      label: 'Days shown',
      value: state.range,
      options: [
        { value: 14, label: '14 days' },
        { value: 30, label: '30 days' },
        { value: 90, label: '90 days' },
      ],
      onChange(value) {
        state.range = value
        drawChart()
      },
    }),
    chart,
    kit.h(
      'p',
      { class: 'note traffic-method' },
      'Visits count browser GETs to /, /how-to-play.html and /leaderboard, including the index and leaderboard HTML aliases, with a 2xx or 3xx response. We exclude known bots, previews, scripts and health checks. Unique visitors count distinct client addresses among those visits. Shared addresses can undercount people. Error rates include all requests. Response times exclude WebSocket connections. Edge regions show where Railway handled requests.',
    ),
    kit.note(
      `Logs read ${kit.localTime(data.lastGood)}, cached for 5 minutes. Railway keeps HTTP logs for 7 days, so finished days are saved as counts and the history grows from the first read.`,
    ),
  )
}
