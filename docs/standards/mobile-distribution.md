---
type: standard
kind: capability
description: Read when getting an iOS build onto a phone, choosing between internal distribution and TestFlight, building in CI, or publishing an over-the-air update.
version: 4.1.0
applies_to: [mobile]
---

# Mobile distribution

Your own phone runs a standalone build within minutes of a change, without Apple review; updates reach only builds that can load them, and TestFlight carries the production build to testers.

## Rules

### Builds

- **Required:** three variants, each with one build: Development (`development`, a dev client on the development backend), Preview (`preview-internal`, an ad hoc build) and Production (`production`, the store build). Add no other variant or store-distribution profile. A simulator profile that extends `development` is allowed.
- **Default:** internal first. The owner's daily-driver build is `preview-internal`: an ad hoc (`distribution: "internal"`) build of the Preview variant on the `preview` update channel. JavaScript and asset changes reach it as updates; rebuild only when the runtime fingerprint changes.
- **Required:** TestFlight takes the `production` build: the same binary goes to internal testers, to external testers or a public link after Beta App Review, and then to the App Store. There is no Preview app in App Store Connect. TestFlight testers follow the `production` update channel.
- The daily-driver build uses the production backend, because development deployments are reseeded and wiped. The Preview variant (name, bundle ID, icon) always means production: never point a Preview build at a development backend.
- **Required:** production, preview and development install side by side. `app.config.ts` picks the name (`<App> Preview`, `<App> Dev`), scheme, bundle ID suffix (`.preview`, `.dev`) and icon from `APP_VARIANT`, which each `eas.json` profile sets. Unset means development, so a local run never replaces another install. Preview and dev icons carry a badge (a blue PREVIEW or orange DEV band on iOS; a pill inside Android's adaptive-icon safe zone) baked into the image files, because a launcher icon changes only with a rebuild.
- Native sign-in (for example Sign in with Apple through the auth provider's native API) checks the bundle ID, and in-app-browser SSO returns to `<scheme>://<callback>`. Register each variant's bundle ID and allowlist its callback on the auth instance that variant uses: Preview and production on the live instance; Dev on the test instance. A variant missing there fails social sign-in while email sign-in still works.
- Native dependency, config-plugin, entitlement, or runtime changes need a new build. Store submission, signing, production rollout, and device acceptance are separate release tasks.
- **Default:** build locally (`eas build --local`, or the CI build below) to save EAS Build credits. Use cloud builds when the local toolchain can't build the profile.
- **Default:** on the owner's Mac, run local builds through the hub's builds tool: `node ~/Developer/developer-home/tools/builds.mjs build <app> <profile> <platform>` (`--submit` sends a production build on to TestFlight and refuses an internal build). EAS records only cloud builds, so the tool keeps each local binary in `~/Developer/.builds/<app>/<profile>/<platform>/` (the newest five) with a record of its version, build number, channel, runtime fingerprint and commit. `pnpm builds status` in developer-home shows, per app, channel and platform, the newest build, its newest update, and whether main ships as an update or needs a rebuild; it writes `~/Developer/.builds/STATUS.md` and `index.html`. A binary built another way is added with `builds.mjs record`. The tool runs the build under the app's `scripts/env.mjs exec <environment> --only eas`, so Secret-visibility EAS variables such as `SENTRY_AUTH_TOKEN`, which a local build cannot fetch from EAS, come from Infisical; it needs `infisical login`. When the app has `scripts/convex-drift.mjs`, a build that uses the production backend first checks Convex drift as the CI build does (`--allow-convex-drift` skips it). A non-development build also stops when the app's checkout is behind `origin/main`, because a build of an older commit ships native code that later updates from main cannot reach (`--allow-behind` builds it anyway).
- Follow [build permissions](agent-permissions.md#store-builds-on-the-mac). Agents can start local iOS previews without per-build approval. Production builds and submissions each need explicit approval. Check `pnpm builds cap <app> --json` first. The tool allows three builds per app per Amsterdam calendar day across `preview-internal` and `preview`, including scheduled previews. Running builds reserve slots. Completed builds count on their completion day. Failures free their slots. Pruning keeps the count. Only the owner may override the limit with `--over-cap`.
- The hourly operator posts one Helm round per finished build with new test lines, and one stays open per app and platform. Check `pnpm builds round --recent --open <open-items.json> --json` for pending rounds. A new round asks what the older open rounds of that app and platform still ask, and what older builds in the same list would; resolve the items in its `replaces` once it is in Helm, also when it shows as posted. Leave keys listed in `leaveOpen` open. Skip empty rounds and rounds with `supersededBy`; confirm `unconfirmed` ones with `--posted`. A test line is a check on Eric's own device or account: a round leaves out lines about a merge, a workflow run, App Store Connect or a bundle ID. A build whose app config cannot be read takes its version from the binary.
- **Default:** on the owner's Mac, a launchd job keeps the internal builds current: `pnpm builds auto` in developer-home, every 6 hours (`pnpm builds agent install`). It compares `origin/main` of each app, in a checkout of its own (`~/Developer/.worktrees/<app>/builds-auto`), with the newest iOS builds, and rebuilds `preview-internal` and `development` when there is no build or the runtime fingerprint changed. It seeds the `preview` channel, also later when `main` moved during the build. It never builds production or Android and never submits. A profile needs its own `APP_VARIANT`; without one the job skips it. A failed build is not tried again at the same fingerprint: the job records it in `~/Developer/.builds/auto/attention.json` and the [operator](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md#operator) asks the owner. A profile that lacks a capability or entitlement counts as a signing failure: the request names the bundle ID and capability and gives the Apple login command. When the entry goes, because the build succeeded or a newer failure replaced it, the operator withdraws the request. Every step has a time limit (a build 3 hours, which then counts as failed), so a call that hangs cannot hold up later runs. An app that could not be checked three runs in a row goes into the same file, and the operator files a bug. `pnpm builds auto --dry-run` says what a run would do and changes nothing; `pnpm builds auto <app> --profile <profile> --retry` tries a failed build again.
- Every profile built on EAS's macOS image sets `SHARP_IGNORE_GLOBAL_LIBVIPS=1` when `sharp` is in the workspace (for example through wrangler or miniflare). The image ships Homebrew libvips, so sharp's install check chooses a from-source build that has no `node-gyp`, and `pnpm install` fails.
- A profile whose EAS environment has no `SENTRY_AUTH_TOKEN` sets `SENTRY_DISABLE_AUTO_UPLOAD=true`, or the Release build fails at the upload step. Profiles that report errors keep the upload; see [Sentry monitoring](sentry-monitoring.md).
- **Default:** CI builds are opt-in, through PR labels `build:ios` / `build:android` or a manual run of the [caller](mobile-baseline/templates/mobile-build.yml) and [reusable build](mobile-baseline/templates/eas-local-build.yml) workflows: `eas build --local` on the runner, with the binary as a workflow artifact. Gate each platform at job level so an unlabelled push never starts a macOS runner. The Android job also requires the repository variable `ANDROID_ENABLED` to be `true` ([Android pause](releases.md#android-pause)). Pin `eas-cli` as a dev dependency so CI and local builds match.
- A CI build of a profile that uses the production backend (`preview-internal`, store profiles) first checks that production Convex runs every Convex change in the commit, and stops on drift or when it cannot tell. The reusable build workflow runs the repository's `scripts/eas-build-convex-guard.mjs` in a small Ubuntu job before the build, with `deployments: read`; development builds skip it. A manual run's `allow_convex_drift` input builds anyway. AppElent/workouts holds the reference guard (with `scripts/convex-drift.mjs`); a repository without the script gets a notice and no check.
- CI builds need an `EXPO_TOKEN` secret, cannot read Secret-visibility EAS variables, and cannot answer signing prompts, so iOS ad hoc credentials with registered devices must already exist. GitHub-hosted macOS minutes are free only for public repositories; check a private repository's budget before enabling iOS.

### Updates

- The app config sets `updates.url` (`https://u.expo.dev/<projectId>`) with a `fingerprint` runtime policy. Without `updates.url`, `eas update` publishes but no build ever downloads it.
- Publish updates only through the [publish wrapper](mobile-baseline/templates/publish-update.mjs), as `pnpm mobile:update:<channel>` through `env:exec`, so the Sentry token never lands in a file. The channel sets `APP_VARIANT`, `--environment`, and the source-map upload. A bare `eas update` resolves to the development variant, whose runtime fingerprint no preview or production build has, and nothing reports the mismatch.
- `EXPO_PUBLIC_*` values are inlined at publish time by textual substitution of `process.env.EXPO_PUBLIC_NAME`. Publishing without the channel's environment bakes in the local env file and points production devices at development backends. Read each value with static dot access at every call site; dynamic or destructured reads are not substituted.
- **Default:** add the [fingerprint config](mobile-baseline/templates/fingerprint.config.js) to the mobile target, so editing a `package.json` script does not cut installed builds off from updates. Adding it changes the fingerprint once: rebuild installed preview and production builds before relying on updates. Keep the [baseline](baseline.md) virtual-store path-length setting on every machine: autolinking paths enter the fingerprint.
- **Default:** add a root `.easignore` when the workspace holds local-only files (caches, exports, signing files). It replaces `.gitignore` for uploads, so repeat the ignores that matter.
- **Default:** add the [mobile runtime workflow](mobile-baseline/templates/mobile-runtime.yml). It comments on each PR whether merging needs new builds or can ship as an update, and never fails a PR.
- **Default:** CI publishes the daily-driver channel's update after a merge, once the backend that channel's builds call has deployed. Publishing earlier ships JavaScript that calls functions the backend does not have yet. Gate each platform on the runtime fingerprint (`expo-updates runtimeversion:resolve`): publish only when an earlier update or a finished EAS build on the channel has the same fingerprint; otherwise report in the run summary that a rebuild is due. Skip the publish when nothing the app bundles changed, for example by diffing against a tag the job moves after each publish.
- The `production` channel gets a daily, gated update and store builds ship only for native changes; cadence, gates and versioning are in [releases](releases.md).
- **Default:** the app offers a restart once an update has downloaded: `useUpdates().isUpdatePending` shows the prompt and `Updates.reloadAsync()` restarts. It also checks again on resume (`checkForUpdateAsync`, then `fetchUpdateAsync`), at most hourly. expo-updates applies a download only on the next cold start, and a phone that is never force-quit may not cold-start for weeks. The app never restarts by itself, because a reload interrupts the user.

| Need | Profile | Distribution | Install |
| --- | --- | --- | --- |
| Live reload from the Mac | `development` | internal (dev client) | `devicectl` or EAS link |
| Own phone, daily use | `preview-internal` | internal (ad hoc) + EAS Update | `devicectl` or EAS link |
| Testers without registered devices; release candidate; store release | `production` | App Store Connect → TestFlight → App Store | TestFlight, then App Store |

- **Internal:** no App Store Connect app, export-compliance step or processing wait; an install takes seconds. Limits: registered devices only (100 per device family per membership year), and the ad hoc profile lasts as long as the distribution certificate (about a year).
- **TestFlight:** installs on any invited Apple ID, with crash and feedback reports. Costs: about 15–30 minutes of processing per upload, a duplicate-build-number rule on retries, and builds that expire after 90 days.

## Implementation

1. Register each phone once: `eas device:create` (open the link on the phone), or confirm a USB- or Wi‑Fi-paired device with `xcrun devicectl list devices`.
2. Run the first build of each bundle ID yourself (`pnpm exec eas build -p ios --profile preview-internal`): its interactive Apple login creates the ad hoc profile, after which `--non-interactive` builds work in CI and for agents. Repeat one interactive build after adding a device or an app extension (widgets or Live Activities through `expo-widgets`, share or notification extensions). An extension target has its own bundle ID (`<bundle>.<Target>`) and profile, so non-interactive builds fail with "couldn't find any credentials suitable for internal distribution" until then. An agent that hits this login cannot show its own terminal to the owner: it hands the owner the exact command to paste into their own Terminal (working directory, profile, `--output` path, and `SENTRY_DISABLE_AUTO_UPLOAD=true` where the profile needs it), waits for the `.ipa`, and then registers and installs it.
3. Build and install:

   ```sh
   pnpm exec eas build -p ios --profile preview-internal --local --output dist/preview.ipa
   xcrun devicectl device install app --device <udid> dist/preview.ipa   # phone unlocked
   ```

   For cloud builds, download the `.ipa` from the build's artifact URL, or open the build page on the phone and tap Install.

   Installing over Wi-Fi is optional. When the owner's phone is paired with the Mac (`xcrun devicectl list devices` shows it) and unlocked, an agent may install a finished `preview-internal` build with `xcrun devicectl device install app --device <udid> <file>.ipa`. A failed install (phone locked, away or not paired) is reported in one line and never holds the build or the issue: the build stays in `~/Developer/.builds/<app>/<profile>/ios/`, and the owner installs it later.
4. Copy [fingerprint.mjs](mobile-baseline/templates/fingerprint.mjs) and the publish wrapper into the mobile target's `scripts/`, and add the `mobile:update:<channel>` scripts from the wrapper's header. Publish JavaScript changes:

   ```sh
   pnpm mobile:update:preview --message "<what changed>"
   ```

   The app downloads the update on launch or resume and applies it on the next cold start or from the restart prompt. Local builds are not recorded on EAS, so no fingerprint check can see them: after installing one, publish once with `--without-build` to seed the channel. `pnpm builds build` does this for a preview-channel build from a clean checkout while `origin/main` still equals the built commit: it runs the app's forceable `mobile-update.yml` (`gh workflow run … -f force=true`), or else `pnpm mobile:update:preview --without-build --platform <platform>` (`--no-seed` skips it). A production-channel build is seeded only by a forced production run after Eric's go. Custom release tooling can validate a selection with the [OTA guard example](mobile-baseline/examples/ota-guard.ts).

## Verify

- `pnpm exec expo config --type public` shows `updates.url` and `runtimeVersion`.
- The installed build launches with the Mac's Metro stopped, signs in, and reaches the production backend.
- After a test update, a cold start followed by a second cold start shows the change; or resuming shows the restart prompt, and tapping it shows the change.

## Migration

From 3.x: apply the [updated build permissions](agent-permissions.md#store-builds-on-the-mac) on the Mac. No app changes are required.
