import { setTimeout as pause } from 'node:timers/promises'
import { createClient, TrafficError } from './railway.js'
import { reduce, staticFiles, visitorKey } from './classify.js'
import { dayOf, recentDays, summarize } from './aggregate.js'
import { openHistory } from './history.js'
import { validZone } from '../zone.js'

// Site traffic from Railway's HTTP logs. The server reads the logs with a
// token from one variable, keeps a reduced copy of the last seven days in
// memory, and serves counts only. Logs are read when an admin opens the panel
// (at most every five minutes), plus a twice-a-day catch-up that saves
// finished days before Railway deletes their logs.

export const TOKEN_VARIABLE = 'RAILWAY_LOGS_TOKEN'
const MINUTE = 60000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const defaults = Object.freeze({
  window: 7 * DAY, // Railway keeps HTTP logs for seven days
  ttl: 5 * MINUTE, // reuse a refresh this long
  partialTtl: 30000, // sooner when older logs are still loading
  retry: MINUTE, // wait at least this long after a failure
  overlap: 5 * MINUTE, // re-read this much before the newest row, for late rows
  page: 5000, // rows per httpLogs call, Railway's maximum
  maxRows: 200000, // rows held in memory
  callsPerRefresh: 60,
  callsPerHour: 300, // Hobby allows 1000 an hour; leave room for everything else
  deadline: 25000, // a refresh stops starting calls after this
  timeout: 10000, // per call
  concurrency: 3,
  callsPerSecond: 8,
  historyDays: 90,
  catchUpEvery: 30 * MINUTE, // how often the timer checks
  catchUpAfter: 12 * HOUR, // read logs when nothing was read for this long
})

// Deployments in these states never served a request.
const NEVER_RAN = new Set(['BUILDING', 'INITIALIZING', 'QUEUED', 'WAITING', 'NEEDS_APPROVAL', 'SKIPPED'])
// Deployments in these states no longer receive requests.
const STOPPED = new Set(['REMOVED', 'CRASHED', 'FAILED'])

const publicError = (error, at, retryAt) => ({
  code: error.code,
  message: error.message,
  at,
  ...(retryAt && { retryAt }),
})

/**
 * @param {{ token?: string, env?: Record<string, string|undefined>,
 *   fetch?: typeof fetch, now?: () => number, history?: object,
 *   log?: (...args: unknown[]) => void, files?: Set<string>, limits?: object }} options
 */
export function createTraffic({
  token,
  env = process.env,
  fetch = globalThis.fetch,
  now = Date.now,
  history,
  log = console.error,
  files = staticFiles,
  limits = {},
} = {}) {
  const config = { ...defaults, ...limits }
  const names = {
    project: env.RAILWAY_PROJECT_NAME || null,
    environment: env.RAILWAY_ENVIRONMENT_NAME || null,
    service: env.RAILWAY_SERVICE_NAME || null,
  }
  const store = history ?? openHistory(null)
  const key = visitorKey()
  // Use wall time for pacing even when tests inject a frozen calendar.
  const recent = []
  async function pacedFetch(...args) {
    while (recent.length >= config.callsPerSecond) {
      const delay = recent[0] + 1000 - Date.now()
      if (delay > 0) await pause(delay)
      else recent.shift()
    }
    recent.push(Date.now())
    return fetch(...args)
  }
  const client =
    token &&
    createClient({
      token,
      fetch: pacedFetch,
      timeout: config.timeout,
      ids: {
        projectId: env.RAILWAY_PROJECT_ID || undefined,
        environmentId: env.RAILWAY_ENVIRONMENT_ID || undefined,
        serviceId: env.RAILWAY_SERVICE_ID || undefined,
      },
    })

  // Publish a whole read atomically. Failed updates cannot change either
  // cached counts or the interval considered safe to write to SQLite.
  let snapshot = null
  const summaries = new Map()
  const calls = []
  let lastGood = null
  let lastAttempt = null
  let nextAllowed = 0
  let failure = null
  let inflight = null
  let timer = null

  function budget(started) {
    const hourAgo = now() - HOUR
    while (calls.length && calls[0] < hourAgo) calls.shift()
    let left = Math.min(config.callsPerRefresh, config.callsPerHour - calls.length)
    return {
      get left() {
        return left
      },
      take() {
        if (left <= 0 || now() - started > config.deadline) return false
        left--
        calls.push(now())
        return true
      },
    }
  }

  async function listDeployments(spend, since) {
    const found = []
    let after
    for (let page = 0; page < 4; page++) {
      if (!spend.take()) throw new TrafficError('budget')
      const { nodes, next } = await client.deployments({ first: 50, after })
      found.push(...nodes)
      // A skipped or failed build can be older than the window while the
      // preceding deployment was still serving. On this single-instance
      // service only stop at a deployment retired before the lower bound.
      if (
        !next ||
        nodes.some((n) => n.status === 'REMOVED' && Date.parse(n.statusUpdatedAt) + config.overlap < since)
      )
        return found
      after = next
    }
    // More than 200 deployments in the retained window. Do not save a
    // misleading zero for days we cannot establish coverage for.
    throw new TrafficError('budget')
  }

  // Run tasks a few at a time. After a failure no new task starts, and the
  // refresh waits for running ones, so nothing outlives it.
  async function pool(tasks) {
    let next = 0
    let failed = null
    const worker = async () => {
      while (!failed && next < tasks.length) {
        const task = tasks[next++]
        try {
          await task()
        } catch (error) {
          // A later in-flight 429 can impose a longer wait than an earlier error.
          if (!failed || (error.retryAfter ?? 0) > (failed.retryAfter ?? 0)) failed = error
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(config.concurrency, tasks.length) }, worker))
    if (failed) throw failed
  }

  async function sync() {
    const started = now()
    const windowStart = started - config.window
    const spend = budget(started)
    if (spend.left < 2) throw new TrafficError('budget')
    // Detecting the token kind takes one or two calls.
    if (!client.mode) {
      if (!spend.take() || !spend.take()) throw new TrafficError('budget')
      await client.connect()
    }
    const listed = await listDeployments(spend, windowStart)
    const previous = snapshot?.truncated ? null : snapshot
    const rows = new Map()
    const deployments = new Map()
    for (const [id, row] of previous?.rows ?? []) if (row.t >= windowStart) rows.set(id, row)
    let truncated = false
    let partial = false
    // Read backwards. Preserve nanoseconds at page boundaries and tolerate
    // an inclusive anchor. A full duplicate page can occur during overlap.
    // Return the exact resume cursor, or null once the interval is complete.
    async function walk(id, from, to, anchorDate = new Date(to).toISOString()) {
      const beforeDate = new Date(from).toISOString()
      for (;;) {
        if (rows.size >= config.maxRows) {
          truncated = true
          return anchorDate
        }
        if (!spend.take()) return anchorDate
        const beforeLimit = Math.min(config.page, config.maxRows - rows.size)
        const page = await client.httpLogs(id, { beforeDate, anchorDate, beforeLimit })
        let oldest = null
        for (const entry of page) {
          if (
            !entry?.requestId ||
            !Number.isFinite(Date.parse(entry.timestamp)) ||
            !Number.isInteger(entry.httpStatus)
          )
            throw new TrafficError('bad-response')
          const t = Date.parse(entry.timestamp)
          if (t < from || t > to) continue
          if (!oldest || entry.timestamp < oldest) oldest = entry.timestamp
          if (rows.has(entry.requestId)) continue
          if (rows.size >= config.maxRows) {
            truncated = true
            return anchorDate
          }
          rows.set(entry.requestId, reduce(entry, key, files))
        }
        if (page.length < beforeLimit) return null
        if (!oldest || oldest === anchorDate) {
          if (rows.size >= config.maxRows) truncated = true
          return anchorDate
        }
        anchorDate = oldest
      }
    }

    // [cursor, hi] is the contiguous portion read for a deployment. Bring its
    // tail up to date first. If a budget interrupts a tail, resume the gap
    // as older work on the next refresh, retaining the existing rows.
    const tails = []
    const backfill = []
    for (const node of listed) {
      if (NEVER_RAN.has(node.status)) continue
      const stopped = STOPPED.has(node.status)
      const stoppedAt = Date.parse(node.statusUpdatedAt)
      const old = previous?.deployments.get(node.id)
      const end =
        stopped && Number.isFinite(stoppedAt)
          ? Math.min(started, stoppedAt + config.overlap)
          : stopped && old?.stopped
            ? old.hi
            : started
      const start = Math.max(Date.parse(node.createdAt), windowStart)
      if (end <= start) continue
      const d = { id: node.id, stopped, hi: end, cursor: old ? old.cursor : new Date(end).toISOString() }
      if (d.cursor && Date.parse(d.cursor) < start) d.cursor = null
      deployments.set(d.id, d)
      if (old && old.hi < end) {
        const from = Math.max(start, old.hi - config.overlap)
        tails.push(async () => {
          const cursor = await walk(d.id, from, end)
          if (cursor) {
            d.cursor = cursor
            partial = true
          }
        })
      }
      if (d.cursor)
        backfill.push(async () => {
          if (partial) return
          d.cursor = await walk(d.id, start, end, d.cursor)
          if (d.cursor) partial = true
        })
    }
    await pool(tails)
    await pool(backfill)
    let completeFrom = windowStart
    // The cursor millisecond itself can contain further unread requests.
    for (const d of deployments.values())
      if (d.cursor) completeFrom = Math.max(completeFrom, Date.parse(d.cursor) + 1)
    snapshot = {
      rows,
      deployments,
      windowStart,
      completeFrom,
      completeTo: started,
      partial: partial || truncated,
      truncated,
    }
    summaries.clear()
  }

  /** Start a refresh unless one ran recently. Never throws. */
  function refresh() {
    if (!client) return Promise.resolve()
    if (inflight) return inflight
    const at = now()
    if (at < nextAllowed) return Promise.resolve()
    lastAttempt = at
    inflight = sync()
      .then(() => {
        lastGood = now()
        failure = null
        nextAllowed = lastGood + (snapshot.partial && !snapshot.truncated ? config.partialTtl : config.ttl)
      })
      .catch((error) => {
        const known = error instanceof TrafficError ? error : new TrafficError('bad-response')
        const wait = Math.max(config.retry, (known.retryAfter ?? 0) * 1000)
        nextAllowed = now() + wait
        failure = publicError(
          known,
          now(),
          known.code === 'rate-limited' || known.code === 'budget' ? nextAllowed : null,
        )
        // A refused token is detected again next time, in case it was replaced.
        if (known.code === 'unauthorized') client.reset()
        // The code only: never the error object, upstream text or token.
        log('Traffic: Railway logs unavailable', known.code)
      })
      .finally(() => {
        inflight = null
      })
    return inflight
  }

  function totals(zone) {
    // Rebucket the same cached rows at local midnight without spending an
    // API call. Never advance the known coverage just because time passed.
    const calendar = now()
    const cached = summaries.get(zone)
    if (cached?.today.day === dayOf(zone)(calendar)) return cached
    const { rows, completeFrom, completeTo, partial, truncated } = snapshot
    const summary = summarize(rows.values(), {
      timeZone: zone,
      now: calendar,
      completeFrom,
      completeTo,
      settle: config.overlap,
    })
    // A partial backfill may still contain entire recent days.
    const complete = summary.days.filter((d) => d.complete)
    if (complete.length) store.save(zone, complete, lastGood)
    const result = {
      ...summary,
      asOf: calendar,
      partial,
      truncated,
      history: pastDays(zone, summary.days, calendar),
    }
    if (summaries.size >= 8) summaries.delete(summaries.keys().next().value)
    summaries.set(zone, result)
    return result
  }

  function pastDays(zone, live, at) {
    const day = dayOf(zone)
    const keys = recentDays(config.historyDays, at, day)
    const covered = new Set(live.filter((d) => !d.partial).map((d) => d.day))
    return store.load(zone, keys[0], keys.at(-1)).filter((d) => !covered.has(d.day))
  }

  return {
    get configured() {
      return Boolean(token)
    },
    refresh,
    /** The panel's JSON for one timezone. Never throws. */
    async snapshot({ timeZone } = {}) {
      const zone = validZone(timeZone) ?? 'UTC'
      try {
        if (!token) return { status: 'setup', variable: TOKEN_VARIABLE, names, zone }
        await refresh()
        if (!snapshot)
          return {
            status: 'error',
            error: failure ?? publicError(new TrafficError('unavailable'), now()),
            lastGood: store.lastSaved(zone),
            zone,
            history: pastDays(zone, [], now()),
          }
        return {
          status: failure ? 'error' : 'ok',
          ...(failure && { error: failure }),
          lastGood,
          checked: lastAttempt,
          ...totals(zone),
        }
      } catch (error) {
        // Nothing here may reach the page as a stack trace.
        log('Traffic: panel failed')
        return {
          status: 'error',
          error: publicError(new TrafficError('bad-response'), now()),
          lastGood,
          zone,
          history: [],
        }
      }
    },
    /**
     * Save finished days for every timezone an admin has used, when no log was
     * read for a while. Keeps history across gaps longer than the retention.
     */
    async catchUp() {
      if (!client || !store.enabled) return false
      const at = now()
      const zones = store
        .zones()
        .filter((zone) => validZone(zone) && at - store.lastSaved(zone) >= config.catchUpAfter)
      if (!zones.length) return false
      await refresh()
      if (failure || lastGood === null) return false
      for (const zone of zones) totals(zone)
      return true
    },
    startTimer() {
      if (timer || !client) return
      timer = setInterval(() => this.catchUp().catch(() => {}), config.catchUpEvery)
      timer.unref?.()
    },
    stopTimer() {
      clearInterval(timer)
      timer = null
    },
  }
}
