import { playStep } from './player-count.js'

// A PostHog project token is public by design. It can only send events.
const TOKEN = 'phc_CJnR424kEmVdH9bLefjgVc2DC8etYNvom29WxqmPoo5a'
const API = 'https://us.i.posthog.com'
// Local runs, tests and forks never report. The admin panel never loads this.
const SITE = 'f1.ameeet.dev'

// Invitations carry a room code in the query, and the code is enough to join.
// Keep only campaign tags on our own links and no query on anyone else's.
export function cleanUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return value
  try {
    const url = new URL(value)
    const tags = [...url.searchParams].filter(([name]) => url.hostname === SITE && name.startsWith('utm_'))
    url.search = new URLSearchParams(tags)
    url.hash = ''
    url.username = url.password = ''
    return url.href
  } catch {
    return null
  }
}

export function cleanEvent(event) {
  if (!event) return event
  const clean = (value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, clean(item)]))
      : cleanUrl(value)
  const out = { ...event, properties: clean(event.properties) }
  if (event.$set) out.$set = clean(event.$set)
  if (event.$set_once) out.$set_once = clean(event.$set_once)
  return out
}

// Read before the menu rewrites the address. Invites often arrive with no referrer.
const invited = globalThis.location ? new URLSearchParams(location.search).has('room') : false

async function load() {
  if (document.readyState !== 'complete')
    await new Promise((done) => addEventListener('load', done, { once: true }))
  // Let the menu settle first. Safari has no idle callback.
  await new Promise((done) =>
    globalThis.requestIdleCallback ? requestIdleCallback(done, { timeout: 3000 }) : setTimeout(done, 1000),
  )
  const { posthog } = await import('posthog-js/dist/module.slim.no-external.js')
  posthog.init(TOKEN, {
    api_host: API,
    defaults: '2026-05-30',
    // Recognise returning visitors on this site only, not across ameeet.dev.
    persistence: 'localStorage+cookie',
    cross_subdomain_cookie: false,
    person_profiles: 'never',
    capture_pageview: true,
    capture_pageleave: true,
    before_send: (event) => cleanEvent(event && { ...event, properties: { ...event.properties, invited } }),
    mask_personal_data_properties: true,
    // Visits and the events below are enough. Nothing else may run beside the 3D view.
    autocapture: false,
    rageclick: false,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_performance: false,
    capture_exceptions: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
  })
  return posthog
}

const ready = globalThis.location?.hostname === SITE ? load().catch(() => null) : null

function report(name, details) {
  if (!ready) return
  const timestamp = new Date()
  void ready.then((posthog) => posthog?.capture(name, details, { timestamp })).catch(() => {})
}

const STEPS = ['drive_started', 'race_started', 'race_finished']

// One tracker per grid. A race entered directly also counts as driving, so a
// funnel keeps every starter. Reconnecting to the same grid adds nothing.
export function trackSession(details, send = report) {
  let reached = 0
  return (phase, car) => {
    const step = playStep(phase, car)
    while (reached < step) send(STEPS[reached++], details)
  }
}
