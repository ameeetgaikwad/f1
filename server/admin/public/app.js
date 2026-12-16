// Loads every panel listed in the page: its browser module from
// ./panels/<id>.js and its data from /admin/api/panels/<id>.
import * as kit from './kit.js'

const states = new Map()
const loaded = new Map()
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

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
    body.replaceChildren()
    module.render(body, data, kit, states.get(id), () => load(section))
    loaded.set(id, Date.now())
    stamp.textContent = `Updated ${time.format(generated)}`
    section.dataset.state = 'ready'
  } catch (error) {
    body.replaceChildren(kit.note(`Couldn’t load this panel (${error.message}). Refresh to try again.`))
    section.dataset.state = 'error'
  } finally {
    body.setAttribute('aria-busy', 'false')
  }
}

const sections = [...document.querySelectorAll('[data-panel]')]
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
