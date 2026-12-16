// Helpers every admin panel receives as `kit`. Plain DOM and inline SVG, no
// dependencies. The page's CSP forbids inline style attributes, so set styles
// through classes or `node.style` only.
export { byDay, dayKey, isPeak, lastDays } from './days.js'

const SVG = 'http://www.w3.org/2000/svg'
export const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

function build(node, props, children) {
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue
    if (name === 'text') node.textContent = value
    else if (name.startsWith('on') && typeof value === 'function') node.addEventListener(name.slice(2), value)
    else node.setAttribute(name, value === true ? '' : String(value))
  }
  node.append(...children.flat(Infinity).filter((child) => child != null && child !== false))
  return node
}
// h('p', { class: 'note', text: 'Hi' }) or h('ul', null, h('li', null, 'One'))
export const h = (tag, props, ...children) => build(document.createElement(tag), props, children)
export const svg = (tag, props, ...children) => build(document.createElementNS(SVG, tag), props, children)

const numbers = new Intl.NumberFormat()
export const fmt = (n) => (n == null ? '—' : numbers.format(n))
const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const localTime = (ms) => clock.format(ms)
// The CLI's spelling: `2026-12-16 05:02:11 UTC`.
export const utcTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
const calendar = (options) => new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...options })
const shortDay = calendar({ day: 'numeric', month: 'short' })
const longDay = calendar({ weekday: 'short', day: 'numeric', month: 'short' })
const day = (key) => Date.UTC(...key.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0)))
// Labels for a `YYYY-MM-DD` calendar day from dayKey().
export const dayShort = (key) => shortDay.format(day(key))
export const dayLong = (key) => longDay.format(day(key))

export const note = (text) => h('p', { class: 'note', text })

// A row of headline numbers: [{ id, label, value, detail }]. `value` is a
// number; `detail` is text, a node or an array of lines.
export function tiles(items) {
  return h(
    'dl',
    { class: 'tiles' },
    items.map(({ id, label, value, detail }) =>
      h(
        'div',
        { class: 'tile', 'data-stat': id },
        h('dt', { text: label }),
        h('dd', { class: 'value', 'data-value': value ?? '', text: fmt(value) }),
        [detail ?? []].flat().map((line) => h('dd', { class: 'detail' }, line)),
      ),
    ),
  )
}

// A segmented choice such as 14 / 30 days. Calls onChange(value).
export function choice({ label, options, value, onChange }) {
  const group = h('div', { class: 'choice', role: 'group', 'aria-label': label })
  for (const option of options) {
    const button = h('button', {
      type: 'button',
      'aria-pressed': String(option.value === value),
      'data-value': option.value,
      text: option.label,
      onclick() {
        for (const b of group.children) b.setAttribute('aria-pressed', String(b === button))
        onChange(option.value)
      },
    })
    group.append(button)
  }
  return group
}

function niceScale(max) {
  if (max <= 0) return { top: 4, step: 1 }
  const raw = max / 4
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, [1, 2, 5, 10].find((s) => s * magnitude >= raw) * magnitude)
  return { top: Math.ceil(max / step) * step, step }
}

// A rounded-top column segment, square at the bottom.
function column(x, y, width, height, round) {
  const r = round ? Math.min(4, width / 2, height) : 0
  const bottom = y + height
  return `M${x},${bottom}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${bottom}Z`
}

/**
 * Daily columns, stacked bottom to top in `series` order.
 * @param {{ label: string,
 *   series: { key: string, label: string, tone: string }[],
 *   days: { key: string, tracked: boolean, values: Record<string, number> }[] }} spec
 *   `days` is oldest first and ends today. `tone` picks the colour class
 *   (`solo`, `online`, `players`, `practice`); add one in admin.css for a new series.
 */
export function columns({ label, series, days }) {
  const total = (d) => series.reduce((sum, s) => sum + (d.values[s.key] ?? 0), 0)
  const describe = (d) => {
    if (!d.tracked) return `${dayLong(d.key)}: not tracked`
    const parts =
      series.length > 1
        ? ` (${series.map((s) => `${fmt(d.values[s.key] ?? 0)} ${s.label.toLowerCase()}`).join(', ')})`
        : ''
    return `${dayLong(d.key)}: ${fmt(total(d))}${parts}`
  }
  const legend =
    series.length > 1 &&
    h(
      'ul',
      { class: 'legend' },
      series.map((s) =>
        h('li', null, h('span', { class: `swatch tone-${s.tone}`, 'aria-hidden': 'true' }), s.label),
      ),
    )
  const tip = h('div', { class: 'tip', 'aria-hidden': 'true', hidden: true })
  const plot = h('div', { class: 'plot' }, tip)
  const rows = [...days].reverse().map((d) =>
    h(
      'tr',
      { 'data-day': d.key },
      h('th', { scope: 'row', text: dayLong(d.key) }),
      series.map((s) => h('td', { text: d.tracked ? fmt(d.values[s.key] ?? 0) : '—' })),
      series.length > 1 && h('td', { text: d.tracked ? fmt(total(d)) : '—' }),
    ),
  )
  const table = h(
    'details',
    { class: 'table-view' },
    h('summary', { text: 'Table' }),
    h(
      'table',
      null,
      h('caption', { class: 'visually-hidden', text: label }),
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col', text: 'Day' }),
          series.map((s) => h('th', { scope: 'col', text: s.label })),
          series.length > 1 && h('th', { scope: 'col', text: 'Total' }),
        ),
      ),
      h('tbody', null, rows),
    ),
  )
  const figure = h('figure', { class: 'columns', 'aria-label': label }, legend, plot, table)

  let width = 0
  let active = -1
  function show(i, geometry) {
    const d = days[i]
    active = i
    for (const hit of plot.querySelectorAll('.hit'))
      hit.classList.toggle('active', Number(hit.dataset.index) === i)
    const rows = d.tracked
      ? series.map((s) =>
          h(
            'span',
            { class: 'tip-row' },
            h('span', { class: `swatch tone-${s.tone}` }),
            `${s.label} `,
            h('b', { text: fmt(d.values[s.key] ?? 0) }),
          ),
        )
      : [h('span', { class: 'tip-row', text: 'Not tracked yet' })]
    if (d.tracked && series.length > 1)
      rows.push(h('span', { class: 'tip-row' }, 'Total ', h('b', { text: fmt(total(d)) })))
    tip.replaceChildren(h('strong', { text: dayLong(d.key) }), ...rows)
    tip.hidden = false
    const { center, top } = geometry(i)
    const left = Math.min(Math.max(0, center - tip.offsetWidth / 2), width - tip.offsetWidth)
    tip.style.left = `${left}px`
    tip.style.top = `${Math.max(0, top - tip.offsetHeight - 8)}px`
  }
  function hide() {
    active = -1
    tip.hidden = true
    for (const hit of plot.querySelectorAll('.hit.active')) hit.classList.remove('active')
  }

  function render() {
    const height = width < 480 ? 176 : 200
    const max = Math.max(0, ...days.filter((d) => d.tracked).map(total))
    const { top, step } = niceScale(max)
    const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step)
    const left = 10 + 7 * fmt(top).length
    const right = 4
    const above = 20
    const below = 24
    const plotWidth = width - left - right
    const plotHeight = height - above - below
    const band = plotWidth / days.length
    const barWidth = Math.max(2, Math.min(24, band * 0.62))
    const y = (v) => above + plotHeight - (v / top) * plotHeight
    const chart = svg('svg', {
      class: 'chart',
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      role: 'group',
      'aria-label': label,
    })
    const untracked = days.findIndex((d) => d.tracked)
    const gap = untracked === -1 ? days.length : untracked
    if (gap > 0) {
      chart.append(
        svg('rect', { class: 'untracked', x: left, y: above, width: band * gap, height: plotHeight }),
      )
      if (band * gap > 84)
        chart.append(
          svg('text', {
            class: 'untracked-label',
            x: left + (band * gap) / 2,
            y: above + plotHeight / 2,
            text: 'Not tracked',
          }),
        )
    }
    for (const t of ticks) {
      chart.append(
        svg('line', { class: t ? 'grid' : 'base', x1: left, x2: width - right, y1: y(t), y2: y(t) }),
      )
      chart.append(svg('text', { class: 'tick', x: left - 6, y: y(t), text: fmt(t) }))
    }
    const labelEvery = Math.ceil(days.length / Math.max(2, Math.floor(plotWidth / 48)))
    days.forEach((d, i) => {
      const x = left + band * i + (band - barWidth) / 2
      if (d.tracked) {
        const drawn = series.filter((s) => (d.values[s.key] ?? 0) > 0)
        let base = 0
        drawn.forEach((s, j) => {
          const value = d.values[s.key]
          const bottom = y(base) - (j ? 2 : 0)
          const peak = y(base + value)
          base += value
          chart.append(
            svg('path', {
              class: `bar tone-${s.tone}`,
              d: column(
                x,
                Math.min(peak, bottom - 1),
                barWidth,
                Math.max(1, bottom - peak),
                j === drawn.length - 1,
              ),
            }),
          )
        })
      }
      if ((days.length - 1 - i) % labelEvery === 0)
        chart.append(
          svg('text', {
            class: 'xtick',
            x: left + band * (i + 0.5),
            y: height - 6,
            text: i === days.length - 1 ? 'Today' : dayShort(d.key),
          }),
        )
    })
    const today = days.at(-1)
    if (today?.tracked)
      chart.append(
        svg('text', {
          class: 'cap',
          x: left + band * (days.length - 0.5),
          y: y(total(today)) - 6,
          text: fmt(total(today)),
        }),
      )
    const geometry = (i) => ({
      center: left + band * (i + 0.5),
      top: days[i].tracked ? y(total(days[i])) : above + plotHeight / 2,
    })
    days.forEach((d, i) => {
      const hit = svg('rect', {
        class: 'hit',
        x: left + band * i,
        y: above,
        width: band,
        height: plotHeight,
        // One tab stop per chart; arrow keys move between days.
        tabindex: i === days.length - 1 ? 0 : -1,
        role: 'img',
        'aria-label': describe(d),
        'data-index': i,
        'data-day': d.key,
        'data-total': d.tracked ? total(d) : 'untracked',
      })
      // Hover is for a mouse. A tap or keyboard focus shows the day until
      // another day, a tap elsewhere or a blur replaces it. Touch also sends
      // pointerleave as the finger lifts, so it must not hide the tooltip.
      hit.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && show(i, geometry))
      hit.addEventListener('focus', () => show(i, geometry))
      hit.addEventListener('click', () => show(i, geometry))
      hit.addEventListener('blur', hide)
      chart.append(hit)
    })
    chart.addEventListener('pointerleave', (event) => event.pointerType === 'mouse' && hide())
    chart.addEventListener('keydown', (event) => {
      const hits = [...chart.querySelectorAll('.hit')]
      const from = hits.indexOf(document.activeElement)
      const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: hits.length - 1 }[event.key]
      if (from < 0 || to === undefined || !hits[to]) return
      event.preventDefault()
      hits[from].setAttribute('tabindex', -1)
      hits[to].setAttribute('tabindex', 0)
      hits[to].focus()
    })
    plot.querySelector('svg')?.remove()
    plot.prepend(chart)
    if (active >= 0) show(active, geometry)
  }

  // Some mobile browsers never move focus off an SVG shape, so a tap
  // elsewhere hides the tooltip explicitly.
  function outside(event) {
    if (!figure.isConnected) return document.removeEventListener('pointerdown', outside)
    if (active >= 0 && !plot.contains(event.target)) hide()
  }
  document.addEventListener('pointerdown', outside)
  const observer = new ResizeObserver(() => {
    if (!figure.isConnected) return observer.disconnect()
    const next = Math.round(plot.clientWidth)
    if (next && next !== width) {
      width = next
      render()
    }
  })
  observer.observe(plot)
  return figure
}
