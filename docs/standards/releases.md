---
type: standard
kind: capability
description: Read when deciding when a change ships where (web, preview app, production app, store build), or when versioning, tagging, or rolling back a release.
version: 4.1.0
applies_to: [web, backend, mobile]
---

# Releases

[Setup and first release](releases/setup.md).

## Rules

### Cadence per target

- Web and Convex ship each [shipping merge](deployments.md) unbatched: staging after CI `check`, production after staging deploy and smoke passed.
- **Default:** staging web has its own Convex ([environments](environments.md)); sharing production Convex is a recorded exception where backward compatibility is the only guard.
- Backend changes stay backward compatible, since installed builds call production Convex for weeks: expand, ship the client, contract once no supported build uses the old shape, or wait for the owner.
- Keep `main` releasable: no long-lived branches but a [hotfix branch](#hotfix-branch); unfinished user-facing work hides behind an off flag.

### Production app updates (daily)

- A daily job publishes `production` per platform only when bundled files changed since `ota-production`, the commit soaked 24 hours on `preview`, its production backend deployed, and an earlier update or a finished build on `production` has the same runtime fingerprint.
- On a fingerprint mismatch it reports "store build due" and publishes nothing.
- After a publish the manager checks Sentry, rolls back a regression with `eas update:rollback` (or republishes the previous group) and fixes forward.
- No card per daily update. Native changes and a forced publish on a fingerprint mismatch wait for the owner.
- Keep `runtimeVersion.policy: "fingerprint"` with the shared [fingerprint config](mobile-baseline/templates/fingerprint.config.js), never `appVersion` or a hand-set runtime: it keeps updates off builds they would crash (`check-project` checks).

### Store builds

- From the first App Store release on, a native change (new runtime fingerprint) gets a `preview-internal` build and, within days, a store build: the daily update stalls until then. Before it, production builds reach TestFlight only on the owner's go.
- Store builds (App Store, Play, marketplaces such as AltStore PAL) need the owner's decision card, with the [changelog](#changelog), before submission or publication, including marketplace updates; submit only after the owner's yes.
- Build only once the production backend matches `main` and serves both builds.
- Promote the TestFlight-tested build, never rebuild; preview builds cannot be promoted ([builds expire](mobile-distribution.md#updates)).

### Hotfix branch

- Cut `release/<version>` from `v<version>` only for a JavaScript hotfix when `main`'s updates no longer fit the store build after native changes. Its publish waits for the owner's yes; port the fix to `main`, then delete it.

### Android pause

- **Default:** Android is off until repository variable `ANDROID_ENABLED` is `true` ([what pauses, what stays](releases/setup.md#android-switch)). Agents never ask for Android builds, fingerprints or fixes; park Android work in a sub-issue. Re-enabling needs the owner's go.

### Versioning

- SemVer from `expo.version`, which web reads too: `MINOR` per store release, `PATCH` per hotfix release, `MAJOR` for a deliberate break; OTA and web never bump it.
- A store release is one PR, `chore(release): <App> <version>`; build its merge commit and tag it `v<version>`, with a GitHub release of its changelog.
- EAS owns build numbers (`autoIncrement`, `appVersionSource: remote`; `check-project` checks the latter).
- Artefacts report `<version>+<short sha>`: web `/version`, Sentry `<app>@<version>+<short sha>`.

### OTA label

- Only [`releases/ota-label.mjs`](releases/ota-label.mjs) defines it; import or copy unchanged. The label is the update message; pass the sha as `EXPO_PUBLIC_GIT_SHA`.
- About/Settings shows `Versie <version> (<build>) · update <label> · <channel>`, or `geen update` on the embedded bundle.

### Changelog

- OTA workflows move `ota-<channel>[-<platform>]` only when they published, with the publish in its own step, skipped when the gate finds nothing; the changelog reads both.
- PRs use developer-home's `.github/pull_request_template.md` and a Conventional Commit title ([how the changelog reads them](releases/setup.md#how-the-changelog-reads-releases)).

## Verify

- `/version` and Sentry's newest release match `main`; the daily summary says per platform: published, skipped, or store build due.
