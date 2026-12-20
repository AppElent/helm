---
type: standard
kind: platform
description: Read when setting up or changing an Expo Router app, its native configuration, or its EAS build profiles.
version: 4.8.0
applies_to: [mobile]
---

# Mobile baseline

Expo apps share one stack while preserving native identity and release boundaries.

## Rules

### Stack

- Mobile projects use Expo, React Native, and Expo Router on the [shared baseline](baseline.md) (pnpm, TypeScript, Biome, CI, dependency policy). Behavior tests use Jest with jest-expo and React Native Testing Library.
- Select SDK-compatible packages with `pnpm exec expo install`; actual versions live in package and lock files. Do not copy another app's native dependency versions.
- On Expo SDK 57 or newer, [Expo Device Hub](https://github.com/expo/expo-device-hub) is the local simulator/emulator dashboard, installed as development tooling in the Expo target. Older SDKs keep their device workflow until a deliberate SDK upgrade.
- One React version across web and mobile: the root web package pins the exact `react` and `react-dom` versions the Expo SDK installs in `apps/mobile`, so the lockfile resolves one React. A different web version is a recorded exception naming the SDK upgrade that ends it.
- `apps/mobile/tsconfig.json` extends `expo/tsconfig.base` and keeps the root's strictness flags ([baseline](baseline.md)). Shared code layout: [repository layout](repo-layout.md).

### UI

- Native navigation and platform controls sit behind app-owned component interfaces. Check the installed Expo UI skill for SDK-compatible `@expo/ui` controls before adding another control library. Validated forms use TanStack Form with Zod behind those interfaces.
- Colors, spacing, typography, and motion are semantic tokens. Do not copy the web Tailwind/DOM layer into native screens.
- Large collections use a virtualized list; grouped native rows are not virtualized.

### Code boundaries

- Share domain logic through a workspace module when there are real callers. Platform adapters, token storage, permissions, and native lifecycle handling stay in the mobile target. Native code never imports browser globals, DOM components, or server-only modules.
- Backend and auth choices, identities, themes, supported platforms and locales, and release profiles are project-owned. Existing apps keep their tested adapters until an explicit migration is verified.
- Register app identity, scheme, EAS project, permissions, assets, and credentials deliberately.
- Wire [auth](auth.md) (including [session readiness](auth.md#session-readiness-and-protected-data)) and [i18n](i18n.md) through their native adapters.
- Route `EXPO_PUBLIC_*` values through [environments](environments.md). A physical device needs a device-reachable backend URL; its localhost is not the development machine.

### EAS profiles

- The starter `eas.json`: development enables a development client and internal distribution, `preview-internal` is the internal (ad hoc) build on the `preview` channel, and production uses remote version ownership. There is no store-distribution preview profile: TestFlight takes the production build ([mobile distribution](mobile-distribution.md)). Review them before the first EAS build, add profile-specific environment and channel mappings explicitly, and keep existing release profiles intact.
- Builds on phones, TestFlight, over-the-air updates, runtime fingerprints, and CI builds: [mobile distribution](mobile-distribution.md).
- The CI build workflow sets `EXPO_TOKEN` only in the `env` of the steps that use it, never on the workflow or a job, so checkout, setup actions and dependency install scripts never see it. In the [template](mobile-baseline/templates/eas-local-build.yml) those are `Check Expo token` and `eas build --local`.

### Local iOS builds

- `pnpm devbuild:ios` is the iOS dev-client build command, and `pnpm ios` runs the same script: a copy of the [`devbuild-ios.mjs` template](mobile-baseline/templates/devbuild-ios.mjs), whose header explains its flags. It builds, installs and opens the phone app on a simulator or a connected iPhone (`--device`). With `--no-bundler` it installs without opening the app or starting Metro. With `--build-only` it only builds: agents use that, because their simulators come from Simlock and `run-mobile.mjs up` installs the build there ([mobile run](mobile-run.md#dev-client)).
- Never build with plain `expo run:ios`. In an app with a watch target the build also writes watch products, and `@expo/cli` picks the app to install by the shortest build folder and the last product name. It then installs the watch app, or stops because a widget has no `Info.plist`. The template installs the phone app Xcode names instead.
- Change the script in the template, not in one app: the app copies had drifted before (APP-1306).

## Implementation

1. Start from the current upstream Expo Router scaffold. In a monorepo, run the baseline at the mobile target, not the web root:

   ```sh
   node scripts/baseline-mobile.mjs --path apps/mobile --dry-run
   node scripts/baseline-mobile.mjs --path apps/mobile --apply
   ```

   It adds missing Expo run scripts, `scripts/devbuild-ios.mjs` and a starter `eas.json` when absent, and applicable shared repository settings. Existing SDK versions, routes, bundle IDs, Android package IDs, scheme, EAS project ID, profiles, and app config are preserved. Install `expo-dev-client` before using the development-client start command ([development builds](https://docs.expo.dev/develop/development-builds/introduction/)).

2. On SDK 57+, install Device Hub from the mobile directory:

   ```sh
   pnpm exec expo install expo-device-hub --dev --pnpm
   pnpm exec expo start --dev-client
   ```

   It registers itself; open the URL Metro prints (`/_expo/plugins/expo-device-hub` on the selected port). iOS simulators need macOS and Xcode; Android emulators need the Android SDK with `emulator` and `adb`. Its `node-datachannel` dependency needs its native binary for Android streaming: review that install script and allow it in the workspace's build ledger. Do not disable script checks globally.

3. Copy the [test example](mobile-baseline/templates/devbuild-ios.example-test.mjs) to `apps/mobile/scripts/devbuild-ios.test.mjs` and include it in the root Vitest suite, not in the mobile Jest suite.

4. Local iOS builds (`devbuild:ios`, `expo prebuild`, `eas build --local`) run `pod install`. CocoaPods fails with a Ruby `Encoding::CompatibilityError` when the terminal's locale is not UTF-8. `devbuild:ios` sets one itself; for the others set one first, in the shell or its profile:

   ```sh
   export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
   ```

   App runbooks repeat this next to their local iOS build commands.

## Verify

- Types, app tests, and Expo dependency checks pass.
- An actual development or internal build runs on a device or simulator: cold and warm launch, login and logout, navigation, keyboard, safe areas, scaling, offline and error states, and backend reachability. On an iOS simulator, run it with [`scripts/run-mobile.mjs`](mobile-run.md). Native interactions need native verification, not screenshots of the web app; follow the applicable [iOS](ios-design.md) and [Android](android-design.md) rules.
- Device Hub loads and the intended device connects.
- In a CI build's run log, the env block of checkout, the setup actions and `pnpm install` lists no `EXPO_TOKEN`.
- A missing provider credential or untested device path is reported as outstanding work.

## Migration

From 4.7: in `eas-local-build.yml` and `mobile-runtime.yml`, move the action pins to the templates' current majors: `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`, `actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0`, `pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1` and `actions/github-script@3a2844b7e9c422d3c10d287c895573f7108da1b3 # v9.0.0`. Keep `cache: pnpm`, and `package-manager-cache: false` where no install runs: since v6, `actions/setup-node` turns on caching by itself only for npm, so a pnpm job caches only through `cache: pnpm`. If an app-owned `github-script` step calls `require('@actions/github')` or declares `const getOctokit`, use the injected `getOctokit` instead: v9 ships `@actions/github` as ESM only.

From 4.6: in `eas-local-build.yml`, replace `actions/setup-java` v4.9.1 and `actions/upload-artifact` v4.6.2 with the template's Node 24 pins: `actions/setup-java@b6effb05e454b25005698d916606bdc6ffcbf961 # v5.7.0` and `actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f # v6.0.0`. Their inputs and artifact names are unchanged.

From 4.5: in `eas-local-build.yml`, move `EXPO_TOKEN` from the `build` job's `env` to the `Check Expo token` and `eas build --local` steps, as in the [template](mobile-baseline/templates/eas-local-build.yml). Do the same for any other secret a job in the app's build workflows holds.

From 4.4: in `eas-local-build.yml` and `mobile-runtime.yml`, replace `actions/checkout` v4.4.0, `actions/setup-node` v4.4.0, `pnpm/action-setup` v4.3.0 and `actions/github-script` v7.1.0 with the templates' Node 24 pins: `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0`, `actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444 # v5.0.0`, `pnpm/action-setup@fc06bc1257f339d1d5d8b3a19a8cae5388b55320 # v5.0.0` and `actions/github-script@ed597411d8f924073f98dfc5c65a23a2325f34cd # v8.0.0`. Add `package-manager-cache: false` to the `setup-node` step of the job that checks production Convex drift. `actions/setup-node` v5 turns on dependency caching when `package.json` has a `packageManager` field, so a job that sets up Node without installing pnpm sets `package-manager-cache: false`, as the template does.

From 4.3: export the existing `VARIANTS` array in the app’s [fingerprint helper](mobile-baseline/templates/fingerprint.mjs) so the compatibility workflow can check every configured runtime. Keep the app’s own variant names.

From 4.2.1: `--no-bundler` installs without launching. Apps only need to copy the updated `devbuild-ios.mjs` template into `apps/mobile/scripts/`.

From 4.2.0, copy the updated `devbuild-ios.mjs` template and its test again. A bare `--device` counts only iPhones. For an iPad, pass `--device <name|udid>`.

From 4.1: the `devbuild-ios.mjs` template gains `--build-only`, which builds without installing or booting a simulator; copy the template and its test example again.

From 4.0: iOS dev clients are built with the `devbuild-ios.mjs` template, never with plain `expo run:ios`.

1. Copy the [template](mobile-baseline/templates/devbuild-ios.mjs) to `apps/mobile/scripts/devbuild-ios.mjs` and the [test example](mobile-baseline/templates/devbuild-ios.example-test.mjs) to `devbuild-ios.test.mjs` beside it, over an app's own copies.
2. Point `ios` and `devbuild:ios` in `apps/mobile/package.json` at `node scripts/devbuild-ios.mjs`.
3. Replace `expo run:ios` in the app's runbooks.

From 3.4: the `eas-local-build.yml` and `mobile-build.yml` templates check production Convex drift before production-backend CI builds ([mobile distribution](mobile-distribution.md)).

From 3.3: the `mobile-build.yml` template gates its Android job on `vars.ANDROID_ENABLED == 'true'` ([Android pause](releases.md#android-pause)).

From 2.x: OTA publishing, fingerprints, and CI builds moved to [mobile distribution](mobile-distribution.md); template paths are unchanged. Apps from before 2.5 also align the root `react`/`react-dom` pins with `apps/mobile` (or record the exception) and add the root's strictness flags to `apps/mobile/tsconfig.json`.
