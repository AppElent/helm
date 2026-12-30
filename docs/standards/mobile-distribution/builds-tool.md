---
type: standard
kind: capability
version: 2.2.0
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
- Every build stops before EAS when pnpm finds the installed dependencies stale, and names the frozen install to run.

## Daily cap

`pnpm builds cap <app> --json` reports the cap: three builds per app per Amsterdam calendar day across `preview-internal` and `preview`, scheduled previews included. Running builds reserve slots, completed builds count on their completion day, failures free their slots, and pruning keeps the count. Only the owner overrides it with `--over-cap`.

## Test rounds

Follow the [hourly operator](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md#operator) for `pnpm builds round --recent --open <open-items.json> --json`. Keep personal tests in Linear test lines. Agents verify merges, workflows, App Store Connect and bundle IDs. Builds reads the version from the binary if the app config is unreadable. A round posts each line as a Helm check with a stable ID. `pnpm builds round --answer <file>` files one Triage bug per Probleem, once; only an explicit Ok counts as tested.

## Automatic internal builds

**Default:** a launchd job runs `pnpm builds auto` every 6 hours (`pnpm builds agent install`).

- It compares each app's `origin/main`, in its own checkout (`~/Developer/.worktrees/<app>/builds-auto`), with the newest iOS builds, and rebuilds `preview-internal` and `development` when there is no build or the fingerprint changed. It seeds the `preview` channel, also when `main` moved during the build.
- It never builds production or Android and never submits. It asks the owner once when `main` outgrows the iOS production build. A profile without its own `APP_VARIANT` is skipped.
- Read `~/Developer/.builds/auto/attention.json` by kind. Ignore any cached `item` for `build` or `signing`. Builds retries a plain failure once at the next run. Investigate a `retried` failure in Linear, never in Helm.
- For `signing`, check existing work by entry key. Follow [signing](setup.md#first-build) on the listed checkout and profile, using the entry’s command with the ASC environment, including its retry within the cap. Track the attempt on the issue to avoid repeating it hourly. Use the entry key for personal requests (for a cached item use a fresh hands key linked to the issue). Withdraw stale requests when the entry goes.
- Every step has a time limit (a build 3 hours, then failed), so a hung call cannot hold up later runs. An app unchecked three runs in a row goes into the same file, and the operator files a bug.
- `pnpm builds auto --dry-run` changes nothing; `pnpm builds auto <app> --profile <profile> --retry` retries a failed build.
