---
type: standard
kind: capability
version: 1.1.0
applies_to: [backend]
description: Report Convex backend failures to Sentry through managed reporting, the in-deployment job-failure reporter, or a hosted log forwarder.
---

# Sentry Convex reporting

Steps for the [Sentry monitoring standard](../sentry-monitoring.md).

## Choosing a path

- Convex's [managed exception reporting](https://docs.convex.dev/production/integrations/exception-reporting) needs Pro and is set per deployment (Dashboard → Settings → Integrations, with a DSN). Browser instrumentation does not enable it. Before enabling, check the plan and that its environment and user tags match the app's policy; it allows less customization than an SDK.
- On a free plan, client reporting sees only backend failures returned to active users. Scheduled jobs and other unattended failures need the job-failure reporter or an always-on forwarder. If hosting is deferred, leave the forwarder ready and state that unattended coverage is inactive.
- Disable one backend reporting path when moving to another, so events are not ingested twice. Sending events needs no source-map credentials.

## Job-failure reporter (default)

Copy [`examples/convex-job-failures.ts`](examples/convex-job-failures.ts) to `convex/jobFailures.ts`.

- Every cron runs its target through `runCron` (`viaScheduler(target, args)`), so each run is a scheduled job. The target then runs apart from the cron, which no longer skips a tick while it runs: wrap only targets that finish within the interval or are safe to run twice at once. Test that every cron except `report` goes through `runCron`.
- An hourly `report` cron reads jobs created since its last run from `_scheduled_functions` and watches each unsucceeded one until it succeeds or its failure is delivered. The first run reads every retained job but sends no older failure. Its two bookkeeping tables are excluded from account export and deletion.
- It posts to the Sentry envelope endpoint of the deployment's `SENTRY_DSN` with plain `fetch`, sending the function name and a built-in error class (else `Error`) only, never the message or stack: Convex validation messages carry argument keys, IDs and values on any line. The full error stays in the Convex dashboard.
- It groups by function and derives the event ID from the job ID, so a retried delivery never duplicates.
- Set `SENTRY_DSN` only on the production deployment (manifest consumer `convex-functions`); without it nothing is sent.
- A failure of `runCron` or `report` itself shows only in Convex's logs.

## Log forwarder

[`examples/convex-sentry.mjs`](examples/convex-sentry.mjs) is one script (`@sentry/node` only): copy it to `scripts/` and run it on an always-on host with a private deploy key. Keep it for manual runs, never against a deployment that reports itself. A replacement must:

- select one deployment explicitly and read structured execution logs in the installed CLI's verified format, forwarding failed completion records only;
- leave out a `ConvexError` a client received (any caller but `Scheduler` and `Cron`): it is a refusal the function meant to send, and app clients leave it out of their own Sentry reports too. A `ConvexError` in a scheduled job or cron is still forwarded;
- allowlist function and type, deployment, timestamp, request and execution IDs, and sanitized stack and message; exclude console payloads, arguments, return values, and identity;
- use stable event IDs, bounded deduplication, reader restart with backoff, bounded buffering, a shutdown flush, and private deployment credentials;
- document downtime and history gaps and whether delivery has a durable spool; an in-memory reader is best effort.
