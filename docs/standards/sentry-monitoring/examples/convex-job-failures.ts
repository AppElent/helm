import {
  type FunctionArgs,
  type FunctionReference,
  getFunctionName,
  makeFunctionReference,
  type SchedulableFunctionReference,
} from 'convex/server'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { internalAction, internalMutation, internalQuery } from './_generated/server'

/**
 * Reports failed crons and scheduled jobs to Sentry from the deployment itself
 * so no always-on forwarder is needed. Crons run their target
 * through `runCron`, which makes every run a scheduled job. The hourly `report`
 * cron reads the jobs created since its last run from `_scheduled_functions`
 * (the first run reads all retained jobs),
 * keeps the unfinished and failed ones in `jobFailureWatch`, and posts each
 * failure to the deployment's `SENTRY_DSN`; a job stays watched until it
 * succeeds or its failure is delivered, so a job scheduled weeks ahead or a
 * failed delivery is still reported. Without `SENTRY_DSN` it does nothing.
 * Only the function name and the error class leave the deployment: never
 * the message, the stack, arguments, return values, or who scheduled
 * the job. A failure of
 * `runCron` or `report` itself shows only in the Convex dashboard's logs.
 *
 * Copy to `convex/jobFailures.ts`, set `SENTRY_APP`, add both tables to
 * `convex/schema.ts`, and in `convex/crons.ts`:
 *
 *   jobFailureCursor: defineTable({ scannedThrough: v.number(), reportFailedAfter: v.number() }),
 *   jobFailureWatch: defineTable({ jobId: v.id('_scheduled_functions') }),
 *
 *   crons.interval('report failed jobs to Sentry', { minutes: 60 },
 *     internal.jobFailures.report, {})
 *   crons.daily('prune', { hourUTC: 3, minuteUTC: 0 },
 *     internal.jobFailures.runCron, viaScheduler(internal.things.prune, {}))
 */

/** Sentry surface tag of this backend (`<product>-convex`). */
export const SENTRY_APP = 'product-convex'
/** Jobs younger than this wait for the next run, so no commit lands behind the cursor. */
const SETTLE_MS = 60 * 1000
const SCAN_BATCH = 1000
const WATCH_PAGE = 200

/** A cron target's arguments for `runCron`, which schedules it at once. */
export function viaScheduler<
  Ref extends FunctionReference<'mutation' | 'action', 'internal'>,
>(ref: Ref, args: FunctionArgs<Ref>) {
  return { fn: getFunctionName(ref), args }
}

/**
 * Runs a cron's target as a scheduled job, so its failure is recorded. The
 * target runs apart from the cron, so Convex's skip-while-running guard no
 * longer covers it: wrap only targets that finish within the cron's interval
 * or are safe to run twice at once.
 */
export const runCron = internalMutation({
  args: { fn: v.string(), args: v.any() },
  handler: async (ctx, { fn, args }) => {
    const ref = makeFunctionReference(fn) as unknown as SchedulableFunctionReference
    await ctx.scheduler.runAfter(0, ref, args)
  },
})

/**
 * Moves the cursor over one batch of new jobs and watches each that is
 * unfinished, or failed since the first run. The first run reads every retained
 * job, so a job queued long before it is still watched. Returns whether more
 * new jobs wait.
 */
export const track = internalMutation({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    const now = Date.now()
    const cursor = await ctx.db.query('jobFailureCursor').first()
    const from = cursor?.scannedThrough ?? 0
    const reportFailedAfter = cursor?.reportFailedAfter ?? now
    const upTo = now - SETTLE_MS
    const batch = await ctx.db.system
      .query('_scheduled_functions')
      .withIndex('by_creation_time', (q) =>
        q.gt('_creationTime', from).lte('_creationTime', upTo),
      )
      .take(SCAN_BATCH)
    const more = batch.length === SCAN_BATCH
    // A full batch stops before its last creation time, which another job
    // may share; the next batch reads those jobs again.
    const edge = batch[batch.length - 1]?._creationTime
    const kept = more ? batch.filter((job) => job._creationTime < edge) : batch
    const jobs = kept.length ? kept : batch
    for (const job of jobs) {
      const state = job.state.kind
      const watch =
        state === 'pending' ||
        state === 'inProgress' ||
        (state === 'failed' && (job.completedTime ?? now) > reportFailedAfter)
      if (watch) await ctx.db.insert('jobFailureWatch', { jobId: job._id })
    }
    const scannedThrough = more ? jobs[jobs.length - 1]._creationTime : upTo
    if (cursor) await ctx.db.patch(cursor._id, { scannedThrough })
    else await ctx.db.insert('jobFailureCursor', { scannedThrough, reportFailedAfter })
    return more
  },
})

export type WatchedJob = {
  watchId: Id<'jobFailureWatch'>
  state: 'pending' | 'inProgress' | 'success' | 'failed' | 'canceled' | 'gone'
  failure?: JobFailure
}

export type JobFailure = {
  id: string
  name: string
  error: string
  completedTime: number
}

/** One page of watched jobs with their current state. */
export const watched = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query('jobFailureWatch')
      .paginate({ cursor, numItems: WATCH_PAGE })
    const jobs: WatchedJob[] = []
    for (const row of page.page) {
      const job = await ctx.db.system.get(row.jobId)
      if (!job) {
        jobs.push({ watchId: row._id, state: 'gone' })
      } else if (job.state.kind === 'failed') {
        jobs.push({
          watchId: row._id,
          state: 'failed',
          failure: {
            id: job._id,
            name: job.name,
            error: job.state.error ?? 'Unknown error',
            completedTime: job.completedTime ?? job.scheduledTime,
          },
        })
      } else {
        jobs.push({ watchId: row._id, state: job.state.kind })
      }
    }
    return { jobs, isDone: page.isDone, cursor: page.continueCursor }
  },
})

/** Stops watching jobs that finished or whose failure was delivered. */
export const forget = internalMutation({
  args: { watchIds: v.array(v.id('jobFailureWatch')) },
  handler: async (ctx, { watchIds }) => {
    for (const id of watchIds) {
      if (await ctx.db.get(id)) await ctx.db.delete(id)
    }
  },
})

/** Posts every watched failure to Sentry; a refused one is retried next run. */
export const report = internalAction({
  args: {},
  handler: async (ctx): Promise<number> => {
    const dsn = process.env.SENTRY_DSN
    if (!dsn) return 0
    const target = sentryTarget(dsn)
    const environment = process.env.SENTRY_ENVIRONMENT || 'production'
    while (await ctx.runMutation(internal.jobFailures.track, {})) {}
    let cursor: string | null = null
    let sent = 0
    const refused: string[] = []
    for (;;) {
      const page: { jobs: WatchedJob[]; isDone: boolean; cursor: string } =
        await ctx.runQuery(internal.jobFailures.watched, { cursor })
      const done: Id<'jobFailureWatch'>[] = []
      for (const job of page.jobs) {
        if (job.state === 'pending' || job.state === 'inProgress') continue
        if (job.failure) {
          const event = await jobFailureEvent(job.failure, environment)
          const status = await fetch(target.url, {
            method: 'POST',
            headers: target.headers,
            body: envelope(event),
          }).then(
            (response) => (response.ok ? 0 : response.status),
            () => -1,
          )
          if (status !== 0) {
            refused.push(`${job.failure.name} (${status < 0 ? 'network' : `HTTP ${status}`})`)
            continue
          }
          sent++
        }
        done.push(job.watchId)
      }
      if (done.length) await ctx.runMutation(internal.jobFailures.forget, { watchIds: done })
      if (page.isDone) break
      cursor = page.cursor
    }
    if (refused.length) {
      throw new Error(`Sentry refused ${refused.length} failure(s), retried next run: ${refused.join(', ')}`)
    }
    return sent
  },
})

/** The envelope endpoint and auth header of a Sentry DSN. */
export function sentryTarget(dsn: string) {
  const url = new URL(dsn)
  const projectId = url.pathname.split('/').filter(Boolean).pop()
  if (!url.username || !projectId) throw new Error('SENTRY_DSN is not a Sentry DSN.')
  const path = url.pathname.slice(0, url.pathname.lastIndexOf('/'))
  return {
    url: `${url.protocol}//${url.host}${path}/api/${projectId}/envelope/`,
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${url.username}, sentry_client=convex-job-failures/1.0`,
    },
  }
}

/** Error classes named in a report; any other name could be app text. */
const KNOWN_ERRORS = new Set(['ArgumentValidationError', 'ReturnsValidationError', 'ConvexError', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError'])

/**
 * The error class of a failure's text when it is a known one, never its
 * message or stack: Convex puts argument keys, IDs and rejected values in
 * validation messages, and a thrown message can hold user content anywhere.
 */
export function withholdMessage(error: string) {
  const name = /^(?:Uncaught )?([A-Za-z]+)\b/.exec(error)?.[1] ?? ''
  return `${KNOWN_ERRORS.has(name) ? name : 'Error'} (message withheld)`
}

/**
 * A failed job as a Sentry event. The job ID fixes the event ID, so a failure
 * read by two overlapping runs is one event; failures of one function group
 * into one issue.
 */
export async function jobFailureEvent(failure: JobFailure, environment: string) {
  const text = withholdMessage(failure.error)
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${SENTRY_APP}:${failure.id}`),
  )
  const eventId = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32)
  return {
    event_id: eventId,
    timestamp: failure.completedTime / 1000,
    platform: 'javascript',
    level: 'error',
    logger: 'convex.scheduler',
    environment,
    fingerprint: ['convex-job-failure', failure.name],
    tags: { app: SENTRY_APP, func: failure.name, func_type: 'scheduled' },
    exception: {
      values: [
        {
          type: 'ScheduledJobFailed',
          value: `${failure.name}: ${text}`,
          mechanism: { type: 'convex.scheduler', handled: false },
        },
      ],
    },
  }
}

function envelope(event: { event_id: string }) {
  return [
    JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: 'event' }),
    JSON.stringify(event),
  ].join('\n')
}
