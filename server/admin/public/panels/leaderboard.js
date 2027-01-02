// The server sends one page at a time, with this many entries.
const PAGE = 10
const boards = { beginner: 'Beginner', intermediate: 'Intermediate', hard: 'Hard' }
const label = (text) => text[0].toUpperCase() + text.slice(1)

export function render(body, data, kit, state, refresh) {
  const { h, fmt } = kit
  const query = (state.query ??= {})
  // Only the newest request may draw, so a render, a filter or an error drops
  // whatever an earlier one is still waiting for.
  function drop() {
    clearTimeout(state.typing)
    state.request = null
  }
  drop()
  const retry = () =>
    h('button', { type: 'button', class: 'ghost', text: 'Refresh entries', onclick: refresh })
  const unavailable = () =>
    body.replaceChildren(kit.note('The leaderboard is unavailable. Try again later.'), retry())
  if (!data.entries) return unavailable()
  if (!data.total && !data.query) {
    body.append(kit.note('No laps have been submitted yet.'), retry())
    return
  }

  function filter(key, value, wait = 0) {
    drop()
    Object.assign(query, { [key]: value, start: 0 })
    list.setAttribute('aria-busy', 'true')
    state.typing = setTimeout(look, wait)
  }
  const filters = h(
    'div',
    { class: 'lap-filters' },
    h(
      'select',
      { 'aria-label': 'Difficulty', onchange: (e) => filter('board', e.target.value) },
      Object.entries({ '': 'All difficulties', ...boards }).map(([value, text]) =>
        h('option', { value, text, selected: value === (query.board ?? '') }),
      ),
    ),
    kit.choice({
      label: 'Visibility',
      options: ['all', 'visible', 'hidden'].map((value) => ({ value, label: label(value) })),
      value: query.visibility ?? 'all',
      onChange: (value) => filter('visibility', value),
    }),
    h('input', {
      type: 'search',
      value: query.search,
      maxlength: 64,
      placeholder: 'Driver or entry ID',
      'aria-label': 'Find a driver or entry ID',
      oninput: (e) => filter('search', e.target.value, 250),
    }),
  )
  const list = h('ul', { class: 'lap-list', 'aria-label': 'All-time best laps' })
  const summary = h('p', { role: 'status', tabindex: '-1' })
  const previous = h('button', {
    type: 'button',
    class: 'ghost',
    text: 'Previous',
    onclick: () => move(-PAGE),
  })
  const next = h('button', { type: 'button', class: 'ghost', text: 'Next', onclick: () => move(PAGE) })
  const pages = h('div', { class: 'lap-pages' }, previous, next)
  async function move(delta) {
    query.start = Math.max(0, (query.start ?? 0) + delta)
    await look()
    const button = delta > 0 ? next : previous
    if (button.disabled && [button, document.body].includes(document.activeElement)) summary.focus()
  }

  // Ask for the current page and draw it, unless something newer was asked for.
  async function show(message) {
    drop()
    const request = (state.request = {})
    list.setAttribute('aria-busy', 'true')
    try {
      const response = await kit.request('leaderboard', query)
      if (response.status === 401) return location.assign('/admin')
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      const { data } = await response.json()
      if (state.request !== request) return
      if (data.entries) draw(data, message)
      else unavailable()
    } catch (error) {
      if (state.request === request) throw error
    }
  }
  const look = () => show().catch(() => fail('Couldn’t load these entries.'))

  function fail(text) {
    drop()
    const check = retry()
    body.replaceChildren(h('p', { class: 'error', role: 'alert' }, text), check)
    check.focus()
  }

  async function change(entry, button) {
    if (body.getAttribute('aria-busy') === 'true') return
    body.setAttribute('aria-busy', 'true')
    button.disabled = true
    const hidden = !entry.hidden
    button.textContent = hidden ? 'Hiding…' : 'Restoring…'
    try {
      const response = await fetch('/admin/api/leaderboard/visibility', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: entry.id, hidden }),
      })
      if (response.status === 401) return location.assign('/admin')
      if (response.status !== 204) throw Error()
      await show(`${hidden ? 'Hidden' : 'Restored'} · ${entry.nickname} · ${boards[entry.board]}. `)
      if (document.activeElement === document.body) {
        const target = [...list.querySelectorAll('button')].find((item) => item.value === entry.id) ?? summary
        target.focus()
      }
    } catch {
      // The write may have succeeded even if its response was lost.
      fail('Couldn’t confirm the change. Check visibility again.')
    } finally {
      body.setAttribute('aria-busy', 'false')
    }
  }

  function row(entry) {
    const { id, board, nickname, lap, gearbox, input, at, hidden } = entry
    const action = hidden ? 'Restore' : 'Hide'
    return h(
      'li',
      { class: 'lap-entry' },
      h('div', { class: 'lap-driver' }, h('bdi', { text: nickname }), h('small', { text: id })),
      h(
        'div',
        { class: 'lap-board' },
        boards[board],
        h('small', { text: `${label(gearbox)} · ${label(input)}` }),
      ),
      h('div', { class: 'lap-best' }, h('strong', { text: lap }), h('small', { text: kit.localTime(at) })),
      h(
        'div',
        { class: 'lap-action' },
        h('span', { class: hidden ? 'lap-hidden' : 'lap-visible', text: hidden ? 'Hidden' : 'Visible' }),
        h('button', {
          type: 'button',
          class: 'ghost',
          text: action,
          'aria-label': `${action} ${nickname}, ${boards[board]}, entry ${id}`,
          value: id,
          onclick: (e) => change(entry, e.currentTarget),
        }),
      ),
    )
  }

  function draw({ total, start, entries }, message = '') {
    query.start = start
    const end = start + entries.length
    pages.hidden = total <= PAGE
    previous.disabled = start === 0
    next.disabled = end === total
    const range = total > PAGE ? `${fmt(start + 1)}–${fmt(end)} of ` : ''
    summary.textContent =
      message +
      (total ? `${range}${fmt(total)} ${total === 1 ? 'entry' : 'entries'}` : 'No matching entries.')
    list.replaceChildren(...entries.map(row))
    list.setAttribute('aria-busy', 'false')
  }

  body.append(
    kit.note(
      'Each entry shows the all-time best. Hide removes it from All time and This week on that difficulty.',
    ),
    filters,
    h('div', { class: 'lap-summary' }, summary, pages),
    list,
  )
  // A filter can change while a refresh is on its way.
  if (data.query === String(new URLSearchParams(query))) draw(data)
  else look()
}
