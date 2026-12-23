---
type: standard
kind: capability
version: 1.1.0
applies_to: [mobile]
description: How the owner's Mac builds, records, caps and automatically refreshes local app builds with developer-home's builds tool.
---

# Builds tool on the Mac

Details for the [mobile distribution standard](../mobile-distribution.md).

## Local builds

- Run local builds as `node ~/Developer/developer-home/tools/builds.mjs build <app> <profile> <platform>` (`pnpm builds build` in developer-home). `--submit` sends a production build on to TestFlight and refuses an internal build.
- EAS records only cloud builds, so the tool keeps each local binary in `~/Developer/.builds/<app>/<profile>/<platform>/` (the newest five) with its version, build number, channel, runtime fingerprint and commit. Add a binary built another way with `builds.mjs record`.
- `pnpm builds status` shows per app, channel and platform the newest build, its newest update, and whether `main` ships as an update or needs a rebuild; it writes `~/Developer/.builds/STATUS.md` and `index.html`.
- The build runs under the app's `scripts/env.mjs exec <environment> --only eas`, so Secret-visibility EAS variables such as `SENTRY_AUTH_TOKEN`, which a local build cannot fetch from EAS, come from Infisical; it needs `infisical login`.
- With `scripts/convex-drift.mjs` in the app, a production-backend build checks Convex drift as the CI build does (`--allow-convex-drift` skips it).
- A non-development build stops when the checkout is behind `origin/main`, because an older commit ships native code that later updates from `main` cannot reach (`--allow-behind` builds anyway).

## Daily cap

`pnpm builds cap <app> --json` reports the cap: three builds per app per Amsterdam calendar day across `preview-internal` and `preview`, scheduled previews included. Running builds reserve slots, completed builds count on their completion day, failures free their slots, and pruning keeps the count. Only the owner overrides it with `--over-cap`.

## Test rounds

The hourly operator posts one Helm round per finished build with new test lines; one stays open per app and platform.

- `pnpm builds round --recent --open <open-items.json> --json` lists pending rounds. A new round carries what older open rounds of that app and platform, and older builds in the same list, still ask.
- Once it is in Helm, also when it shows as posted, resolve the items in its `replaces`. Leave keys in `leaveOpen` open. Skip empty rounds and rounds with `supersededBy`; confirm `unconfirmed` ones with `--posted`.
- A test line is a check on Eric's own device or account, never a merge, a workflow run, App Store Connect or a bundle ID.
- A build whose app config cannot be read takes its version from the binary.

## Automatic internal builds

**Default:** a launchd job runs `pnpm builds auto` every 6 hours (`pnpm builds agent install`).

- It compares each app's `origin/main`, in its own checkout (`~/Developer/.worktrees/<app>/builds-auto`), with the newest iOS builds, and rebuilds `preview-internal` and `development` when there is no build or the fingerprint changed. It seeds the `preview` channel, also when `main` moved during the build.
- It never builds production or Android and never submits. It asks the owner once, as for a failed build, when `main` outgrows the iOS production build. A profile without its own `APP_VARIANT` is skipped.
- A failed build is not retried at the same fingerprint: it goes into `~/Developer/.builds/auto/attention.json` and the [operator](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md#operator) asks the owner. A missing capability or entitlement counts as a signing failure: the request names the bundle ID and capability and gives the Apple login command. When the entry goes (success or a newer failure), the operator withdraws the request.
- Every step has a time limit (a build 3 hours, then failed), so a hung call cannot hold up later runs. An app unchecked three runs in a row goes into the same file, and the operator files a bug.
- `pnpm builds auto --dry-run` changes nothing; `pnpm builds auto <app> --profile <profile> --retry` retries a failed build.
