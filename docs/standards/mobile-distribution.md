---
type: standard
kind: capability
description: Read when getting an iOS build onto a phone, choosing between internal distribution and TestFlight, building in CI, or publishing an over-the-air update.
version: 5.2.0
applies_to: [mobile]
---

# Mobile distribution

[Setup and profiles](mobile-distribution/setup.md) · [CI builds](mobile-distribution/ci.md) · [Builds tool on the Mac](mobile-distribution/builds-tool.md).

## Rules

### Builds

- Three variants, one build each: Development (`development`, a dev client on the development backend), Preview (`preview-internal`, ad hoc) and Production (`production`, the store build). No other variant or store-distribution profile; a simulator profile extending `development` is allowed.
- **Default:** the owner's daily driver is `preview-internal` on the `preview` channel; rebuild it only on a new runtime fingerprint.
- TestFlight takes the `production` binary, then the App Store. No Preview app exists in App Store Connect; testers follow the `production` channel.
- Preview always uses the production backend, because development deployments are reseeded and wiped.
- Variants install side by side, picked from `APP_VARIANT`, which each `eas.json` profile sets; unset means development, so a local run never replaces another install (`check-project` checks). Register each variant's bundle ID and callback on its auth instance, or social sign-in fails ([profiles](mobile-distribution/setup.md#profiles)).
- Native dependency, config-plugin, entitlement or runtime changes need a new build. Submission, signing, production rollout and device acceptance are separate release tasks.
- The first build of each bundle ID, and one after adding a device or an app extension, needs an interactive Apple login the owner runs in their own Terminal ([first build](mobile-distribution/setup.md#first-build)).
- **Default:** build locally on the owner's Mac to save EAS credits ([builds tool](mobile-distribution/builds-tool.md)); cloud only when the local toolchain can't.
- Follow [build permissions](agent-permissions.md#store-builds-on-the-mac): local iOS previews need no per-build approval; each production build and submission does. Check `pnpm builds cap <app> --json` first: three builds per app per Amsterdam day across `preview-internal` and `preview`; only the owner uses `--over-cap`.
- **Default:** CI builds are opt-in (labels `build:ios` / `build:android` or a manual run), gated per platform at job level so an unlabelled push never starts a macOS runner; Android also needs `ANDROID_ENABLED` ([Android pause](releases.md#android-pause), [CI builds](mobile-distribution/ci.md)).
- When the app has the drift guard, a production-backend build checks Convex drift first and stops on drift or when it cannot tell.

### Updates

- The app config sets `updates.url` (`https://u.expo.dev/<projectId>`) with a `fingerprint` runtime policy; without `updates.url` no build downloads an update.
- Publish only through the [publish wrapper](mobile-baseline/templates/publish-update.mjs), as `pnpm mobile:update:<channel>` via `env:exec`, so the Sentry token never lands in a file. A bare `eas update` silently targets the development fingerprint, which no preview or production build accepts.
- `EXPO_PUBLIC_*` values are inlined at publish time: publishing without the channel's environment points production devices at development backends. Read each with static `process.env.EXPO_PUBLIC_NAME`; dynamic or destructured reads are not substituted.
- **Default:** CI publishes the daily-driver channel after a merge, once the backend its builds call deployed, per platform only on a matching fingerprint (otherwise it reports a rebuild due in the run summary), and skips when nothing bundled changed ([publishing](mobile-distribution/ci.md#update-publishing)).
- `production` gets a daily gated update; store builds ship only for native changes ([releases](releases.md)).
- EAS fingerprint checks cannot see local builds: seed the channel once with `--without-build` after installing one ([seeding](mobile-distribution/setup.md#publish-updates)).
- **Default:** the app offers a restart (`useUpdates().isUpdatePending`, `Updates.reloadAsync()`) and rechecks on resume at most hourly, since a download applies only on a cold start; it never restarts by itself ([restart prompt](mobile-distribution/ci.md#restart-prompt)).
- Internal builds install only on registered devices. TestFlight builds take 15–30 minutes to process, refuse duplicate build numbers and expire after 90 days.

## Verify

- `pnpm exec expo config --type public` shows `updates.url` and `runtimeVersion`.
- The installed build launches with Metro stopped, signs in and reaches the production backend.
- After a test update, two cold starts, or the restart prompt, show the change.
