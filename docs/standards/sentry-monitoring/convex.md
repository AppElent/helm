---
type: standard
kind: capability
version: 2.0.0
applies_to: [backend]
description: Choose and verify one way to report unattended Convex failures to Sentry.
---

# Sentry Convex reporting

Steps for the [Sentry monitoring standard](../sentry-monitoring.md).

## Choose one path per deployment

- **Default:** Use the [incident inbox forwarder](https://github.com/AppElent/developer-home/tree/main/services/incident-inbox). Confirm the deployment, Sentry project and surface tag. Check that the service is reading that deployment. A running service can skip an app without a DSN.
- If the inbox cannot cover the deployment, use a dedicated [log forwarder](#log-forwarder) or [managed exception reporting](https://docs.convex.dev/production/integrations/exception-reporting) on Convex Pro. Check environment and user tags before enabling managed reporting.
- Record gaps in unattended coverage. Client capture misses failures when no user is active.
- From 1.x, check for a copied `convex/jobFailures.ts` before switching. Replace the reporting cron and its wrappers in the app, preserve the scheduled work and keep only one sender active. Handle stored data separately.
- In an authorized test environment, trigger one failed scheduled function and verify exactly one event in the intended Sentry project with the expected deployment and surface tag.

## Log forwarder

For a dedicated reader, run [the example](examples/convex-sentry.mjs) with `@sentry/node` on an always-on host with access to the deployment logs. A replacement must:

- select one deployment explicitly and read structured execution logs in the installed CLI's verified format, forwarding failed completion records only;
- leave out a `ConvexError` a client received (any caller but `Scheduler` and `Cron`): it is a refusal the function meant to send, and app clients leave it out of their own Sentry reports too. A `ConvexError` in a scheduled job or cron is still forwarded;
- allowlist function and type, deployment, timestamp, request and execution IDs, and sanitized stack and message; exclude console payloads, arguments, return values, and identity;
- use stable event IDs, bounded deduplication, reader restart with backoff, bounded buffering, a shutdown flush, and private deployment credentials;
- document downtime and history gaps and whether delivery has a durable spool; an in-memory reader is best effort.
