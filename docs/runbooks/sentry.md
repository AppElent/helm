---
type: runbook
description: Read when a production Convex failure is missing from Sentry, or when changing how the backend reports to Sentry.
version: 1.0.0
---

# Sentry for the Convex backend

Helm's production Convex deployment does not report to Sentry itself.
Developer Home's incident inbox runs on the always-on Mac. It reads the
deployment's logs (`convex logs --jsonl --deployment eric-jansen:helm:prod`)
and forwards every failed execution to the `helm` Sentry project, tagged
`app=helm-convex` with environment `production` (APP-2171). It applies the
same forwarding rules to Gather, Foundry, Fairway and Arcade Club.

## What arrives

| Covered | How it looks in Sentry |
| --- | --- |
| Failed queries, mutations, actions and HTTP actions | The real error message, tags `func`, `func_type`, `caller` and `request_id` |
| Failed crons and scheduled jobs | The same, with `caller` `Cron` or `Scheduler` |
| Convex platform errors, such as a disabled deployment | The same: they are failed executions too |

What never leaves: arguments, return values, log lines and the caller's identity
or IP address. The message is sanitized first: the `Object:`, `Value:` and
`Path:` lines of a validation error, everything a validator line quotes (an
extra field's key, a mismatched ID or literal), email addresses, Bearer tokens,
JWTs and secret query parameters become `[Filtered]` (`sanitizeText` in Developer Home's
`toolkit/standards/sentry-monitoring/examples/convex-sentry.mjs`). Only a
missing required field keeps its name, which comes from Helm's validator, not
from the caller.

A refusal (`ConvexError`) a client received is not forwarded, matching the
clients, which leave it out too. A `ConvexError` in a cron or scheduled job has
no client to show it to, so it is forwarded.

The Sentry poll of the same service files each new `helm-convex` issue in Linear
`Triage`, with source `convex`.

## Limits

- Delivery is best effort and kept in memory. While the Mac or the service is
  down, failures are lost except the last 100 log entries, which it replays on
  restart. A failure Sentry rejects is not sent again.
- In steady state each failure is sent once: one reader per deployment, and an
  event ID derived from the execution, so a replayed entry is not a new event.
  `convex/jobFailures.ts`, the in-deployment reporter for crons and scheduled
  jobs, was removed when the forwarder took over (APP-2171).
- At that cutover a job that failed shortly before can appear twice: once from
  the old reporter (`ScheduledJobFailed: … (message withheld)`) and once from
  the forwarder's replay. A job that failed earlier than the replayed entries
  and was not yet reported by the old reporter is not sent at all.
- Convex's managed exception reporting (Dashboard → Settings → Integrations)
  stays off. It cannot leave out refusals, and it sends the full message, the
  user's token identifier and the client IP address.

## Changing it

The settings live in Developer Home, not in this repository:

- `services/incident-inbox/config.mjs`: Helm's entry sets `convexDeployment`
  and `convexTag`. Setting `convexDeployment` to `null` turns forwarding off.
- `SENTRY_DSN_HELM` in the service's private env file on the Mac
  (`~/Developer/.services/incident-inbox.env`). The value is Helm's public DSN,
  `SENTRY_DSN` in `packages/core/src/observability.ts`. Only Eric edits that
  file.
- The service picks up a merged change to `main` when it restarts.

## Checking it

1. Call a function that does not exist on the production deployment's
   public HTTP API, for example
   `curl -s -X POST https://<deployment>.convex.cloud/api/query -H 'Content-Type: application/json' -d '{"path":"nonexistent:fn","args":{},"format":"json"}'`.
   It changes nothing.
2. Within a minute, Sentry shows an error in project `helm` with
   `app:helm-convex`, `func:nonexistent:fn` and environment `production`.
3. Resolve that Sentry issue, and cancel the Linear issue it files.
