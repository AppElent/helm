---
type: standard
kind: capability
description: Read when adding or reviewing error reporting, tracing, replay, feedback, or source-map uploads.
version: 3.0.0
applies_to: [web, mobile, backend]
---

# Sentry monitoring

Each enabled surface reports actionable errors once, with privacy by default, real deployment environments, and symbolicated stacks. Steps: [setup](sentry-monitoring/setup.md), [Convex reporting](sentry-monitoring/convex.md), [feedback and replay](sentry-monitoring/feedback.md).

## Rules

- Extend the app's existing SDK initialization, error boundaries, and Sentry project; never initialize a second client, wrap the same handler twice, or copy an organization, project, DSN, release name, or sample rate from another app.
- Wire each enabled surface where its errors originate:

| Surface | Application wiring | Coverage limit |
| --- | --- | --- |
| Browser | Initialize before hydration; connect React/route errors and the router's supported tracing integration | Only code executed by that browser |
| Expo native | Initialize once, wrap the root, connect navigation, and configure native build integration | Native crashes, profiling and replay need a built binary verified on a device |
| Cloudflare SSR | Instrument the actual Worker fetch entry with the installed SDK's wrapper or build integration | A framework may swallow the original exception and return a 500 |
| Convex | Choose managed exception reporting, in-deployment job-failure reporting, or an independently hosted log forwarder | Client capture alone cannot observe unattended backend failures |

- Use stable surface tags (`app=product-web`, `product-mobile`, `product-web-server`, `product-convex`). Document whether surfaces share a project in the app's runbook. Clear the opaque user ID on sign-out; attach no email/name by default.
- Capture actionable caught failures at one common boundary, preserve the original error and stack, and rethrow so UI handling still runs. Never capture function arguments/results. Deduplicate repeated capture. Do not propagate trace headers to third parties without an intentional integration.
- Derive environment names from deployment identity, not build mode. **Default:** browser and server disable local delivery by the parsed hostname ([setup](sentry-monitoring/setup.md#environments-and-local-previews)).
- The DSN is public; `SENTRY_AUTH_TOKEN` only authorizes uploads and never lands in `VITE_*`, `EXPO_PUBLIC_*`, a bundle, event data, or tracked dotenv files. Route values through [environments](environments.md).
- Upload source maps only from builds that are deployed or distributed (previews, production, store/OTA releases). Check-only CI builds run without `SENTRY_AUTH_TOKEN`, so they create no release per run, and keep the build-time environment tag so they are never mistaken for a deployment.
- Upload hidden source maps for the exact artifact, then remove public client maps before deployment. Native releases need debug symbols; OTA updates need maps for the exact exported update.
- Record inactive backend coverage explicitly. **Default:** failed crons and scheduled jobs report themselves through the [job-failure reporter](sentry-monitoring/examples/convex-job-failures.ts), copied to `convex/jobFailures.ts` ([Convex reporting](sentry-monitoring/convex.md)); the [log forwarder](sentry-monitoring/examples/convex-sentry.mjs) stays for manual runs.
- Disable automatic PII. Redact query strings, bodies, headers, cookies, stack locals, extras, credentials, and sensitive text before delivery. Replay masks text/inputs and blocks media by default.
- Choose tracing, profiling, replay, and error sampling deliberately and document expected cost. Configure alerts and retention separately.

## Implementation

1. Wire each surface per the table above, with [setup](sentry-monitoring/setup.md) for credentials and source maps.
2. Add the [local-reporting guard](sentry-monitoring/setup.md#environments-and-local-previews) and its regression test, then rebuild or restart running previews so old artifacts stop reporting.

## Verify

- Focused tests cover privacy, duplicate capture, local suppression, and deployed wrapper dispatch.
- Built web and mobile artifacts initialize in order and hold no public secrets or maps.
- In an authorized test environment, send a controlled error per enabled surface and inspect environment, release, surface tag, user policy, original stack, and redaction.
- Confirm an uploaded map resolves a generated stack.
- Test a native binary on a device, and an OTA update separately.
- Verify the chosen backend path with an unattended failure.
