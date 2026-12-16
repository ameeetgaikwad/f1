// Only visible driving tabs beat. Each value lives in this closure for up to
// 90 seconds of play, never in storage, a cookie or the URL.
export const BEAT = 30000
const ROTATE = 3 * BEAT
const CHECK = 3000

/** @param {() => 'solo' | 'online' | null} activity what the tab shows now */
export function trackPresence(activity, env = globalThis) {
  try {
    start(activity, env)
  } catch {}
}

function start(activity, env) {
  const { document } = env
  let tab = null
  let created = 0
  let sent = null
  let at = -Infinity
  let rotating = false
  async function post(here) {
    try {
      await env.fetch('/api/here', {
        method: 'POST',
        headers: { 'X-Tab': tab, 'X-Here': here },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        mode: 'same-origin',
        cache: 'no-store',
        keepalive: true,
      })
    } catch {}
  }
  function leave() {
    if (!tab) return
    const done = post('gone')
    tab = sent = null
    return done
  }
  function check() {
    if (rotating) return
    try {
      const here = document.visibilityState === 'visible' && activity()
      if (!here) return leave()
      const now = env.performance.now()
      if (tab && now - created >= ROTATE) {
        // Retire before replacing so a long race cannot inflate the peak.
        rotating = true
        leave().then(() => {
          rotating = false
          check()
        })
        return
      }
      if (here === sent && now - at < BEAT) return
      if (!tab) {
        const bytes = env.crypto.getRandomValues(new Uint8Array(16))
        tab = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
        created = now
      }
      void post(here)
      sent = here
      at = now
    } catch {}
  }
  env.setInterval(check, CHECK)
  document.addEventListener('visibilitychange', check)
  env.addEventListener('pagehide', leave)
  check()
}
