---
type: standard
kind: capability
version: 1.0.0
applies_to: [mobile]
description: How an app builds binaries in GitHub Actions and on EAS, publishes updates after a merge, and prompts installed builds to restart.
---

# CI builds and updates

Steps for the [mobile distribution standard](../mobile-distribution.md).

## CI builds

- Use the [caller](../mobile-baseline/templates/mobile-build.yml) and [reusable build](../mobile-baseline/templates/eas-local-build.yml) workflows: `eas build --local` on the runner, the binary as an artifact. Pin `eas-cli` as a dev dependency so CI and local builds match.
- Before a production-backend build (`preview-internal`, store profiles), a small Ubuntu job with `deployments: read` runs `scripts/eas-build-convex-guard.mjs` (development builds skip it); a manual run's `allow_convex_drift` builds anyway. AppElent/workouts holds the reference guard (with `scripts/convex-drift.mjs`); a repository without it gets a notice and no check.
- CI needs an `EXPO_TOKEN` secret, cannot read Secret-visibility EAS variables or answer signing prompts, so iOS ad hoc credentials with registered devices must exist. macOS minutes are free only for public repositories: check a private repository's budget before enabling iOS.

## Profile settings

- Every profile built on EAS's macOS image sets `SHARP_IGNORE_GLOBAL_LIBVIPS=1` when `sharp` is in the workspace (for example through wrangler): the image's Homebrew libvips makes sharp build from source without `node-gyp`, and `pnpm install` fails.
- A profile whose EAS environment has no `SENTRY_AUTH_TOKEN` sets `SENTRY_DISABLE_AUTO_UPLOAD=true`, or the Release build fails at upload. Profiles that report errors keep the upload ([Sentry monitoring](../sentry-monitoring.md)).

## Update publishing

- Publish the daily-driver channel after a merge, only once the backend its builds call has deployed: an earlier publish ships JavaScript that calls functions the backend does not have yet.
- Gate each platform on `expo-updates runtimeversion:resolve`: publish only when an earlier update or a finished EAS build on the channel has the same fingerprint; otherwise report in the run summary that a rebuild is due. Skip when nothing bundled changed, for example by diffing against a tag the job moves after each publish.

## Restart prompt

expo-updates applies a download only on the next cold start, and a phone that is never force-quit may not cold-start for weeks. Show the prompt while `useUpdates().isUpdatePending` and restart with `Updates.reloadAsync()`; on resume, run `checkForUpdateAsync` then `fetchUpdateAsync`, at most hourly. Never restart by itself: a reload interrupts the user.
