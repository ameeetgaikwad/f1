// Loads every panel listed in the page: its browser module from
// ./panels/<id>.js and its data from /admin/api/panels/<id>.
import * as kit from './kit.js'

const states = new Map()
const loaded = new Map()

// The panel refreshes as a unit. Keep disclosures and the current control,
// matching a chart by its position and calendar day (indices move at midnight).
function remember(body) {
  const active = document.activeElement
  const indices = (selector) => [...body.querySelectorAll(selector)]
  const open = indices('details').map((d) => d.open && d.querySelector('summary')?.textContent)
  const figure = indices('.columns').indexOf(active.closest('.columns'))
  const controls = '.choice button, select, summary, [tabindex="0"]:not(.hit)'
  const index = indices(controls).indexOf(active)
  return () => {
    indices('details').forEach((details, i) => {
      if (open[i] && open[i] === details.querySelector('summary')?.textContent) details.open = true
    })
    let target = indices(controls)[index]
    if (target && (target.tagName !== active.tagName || target.dataset.value !== active.dataset.value)) return
    if (figure >= 0 && active.matches('.hit')) {
      const chart = indices('.columns')[figure]
      target =
        chart?.querySelector(`.hit[data-day="${CSS.escape(active.dataset.day)}"]`) ??
        chart?.querySelector('.hit[tabindex="0"]')
    }
    target?.focus({ preventScroll: true })
  }
}

async function load(section) {
  const id = section.dataset.panel
  const body = section.querySelector('.panel-body')
  const stamp = section.querySelector('[data-updated]')
  // Don't replace a panel mid-save, or let an earlier read overwrite a newer one.
  if (section.dataset.state && body.getAttribute('aria-busy') === 'true') return
  section.dataset.state = 'loading'
  body.setAttribute('aria-busy', 'true')
  try {
    const [module, response] = await Promise.all([
      import(`./panels/${id}.js`),
      fetch(`/admin/api/panels/${id}?tz=${encodeURIComponent(kit.timeZone)}`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      }),
    ])
    // The session ended: show the sign-in page.
    if (response.status === 401) return location.assign('/admin')
    if (!response.ok) throw Error(`HTTP ${response.status}`)
    const { data, generated } = await response.json()
    if (!states.has(id)) states.set(id, {})
    const restore = remember(body)
    body.replaceChildren()
    module.render(body, data, kit, states.get(id), () => load(section))
    restore()
    loaded.set(id, Date.now())
    stamp.replaceChildren(
      kit.h('time', {
        datetime: new Date(generated).toISOString(),
        title: kit.localTime(generated),
        'aria-label': 'Updated ' + kit.localTime(generated),
        text: 'Updated ' + kit.time(generated),
      }),
    )
    section.dataset.state = 'ready'
  } catch (error) {
    body.replaceChildren(kit.note(`Couldn’t load this panel (${error.message}). Refresh to try again.`))
    stamp.textContent = ''
    section.dataset.state = 'error'
  } finally {
    body.setAttribute('aria-busy', 'false')
  }
}

const sections = [...document.querySelectorAll('[data-panel]')]
const { h } = kit
const menu = h(
  'details',
  { class: 'sections' },
  h('summary', { text: 'Sections' }),
  h(
    'nav',
    { 'aria-label': 'Dashboard sections' },
    sections.map((section) =>
      h('a', {
        href: '#' + section.id,
        text: section.querySelector('h2').textContent,
        onclick() {
          menu.open = false
          section.focus({ preventScroll: true })
        },
      }),
    ),
  ),
)
document.querySelector('.top .brand').after(menu)
document.addEventListener('pointerdown', (event) => {
  if (!menu.contains(event.target)) menu.open = false
})
menu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    menu.open = false
    menu.querySelector('summary').focus()
  }
})
menu.addEventListener('focusout', (event) => {
  if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false
})
for (const section of sections) section.tabIndex = -1

// A bookmarked panel can move while earlier panels replace their loading notes.
// Stop following the initial fragment as soon as the reader takes control.
const anchor = sections.find((section) => '#' + section.id === location.hash)
if (anchor) {
  const observer = new ResizeObserver(() => anchor.scrollIntoView())
  observer.observe(document.querySelector('.panels'))
  const stop = () => observer.disconnect()
  for (const event of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'hashchange'])
    window.addEventListener(event, stop, { once: true })
  setTimeout(stop, 10000)
}

sections.forEach(load)
for (const section of sections) {
  const seconds = Number(section.dataset.refresh)
  if (seconds > 0) setInterval(() => document.visibilityState === 'visible' && load(section), seconds * 1000)
}
// Catch up after the phone was locked or the tab was in the background.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return
  for (const section of sections) {
    const seconds = Number(section.dataset.refresh)
    if (seconds > 0 && Date.now() - (loaded.get(section.dataset.panel) ?? 0) > seconds * 1000) load(section)
  }
})
document.querySelector('[data-refresh-all]')?.addEventListener('click', () => sections.forEach(load))
const zone = document.querySelector('[data-zone]')
if (zone)
  zone.textContent = `Unless marked otherwise, days and times follow this device’s timezone, ${kit.timeZone}.`
