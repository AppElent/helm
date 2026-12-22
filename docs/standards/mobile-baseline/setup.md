---
type: standard
kind: platform
version: 1.0.0
applies_to: [mobile]
description: Read when adopting the mobile baseline in a new Expo app, or migrating an app from mobile baseline 4.x.
---

# Mobile baseline setup

Steps for the [mobile baseline standard](../mobile-baseline.md).

## Adopt

1. Start from the current upstream Expo Router scaffold. In a monorepo, run the baseline at the mobile target, not the web root:

   ```sh
   node scripts/baseline-mobile.mjs --path apps/mobile --dry-run
   node scripts/baseline-mobile.mjs --path apps/mobile --apply
   ```

   It adds missing Expo run scripts, `scripts/devbuild-ios.mjs`, a starter `eas.json` when absent, and applicable shared repository settings. It preserves SDK versions, routes, bundle IDs, Android package IDs, scheme, EAS project ID, profiles, and app config. Install `expo-dev-client` before using the development-client start command.

2. On SDK 57+, install Device Hub from the mobile directory:

   ```sh
   pnpm exec expo install expo-device-hub --dev --pnpm
   pnpm exec expo start --dev-client
   ```

   Open the URL Metro prints (`/_expo/plugins/expo-device-hub` on the selected port). iOS simulators need macOS and Xcode; Android emulators need the Android SDK with `emulator` and `adb`. Its `node-datachannel` dependency needs its native binary for Android streaming: review that install script and allow it in the workspace's build ledger. Never disable script checks globally.

3. Copy the [test example](templates/devbuild-ios.example-test.mjs) to `apps/mobile/scripts/devbuild-ios.test.mjs` and include it in the root Vitest suite, not the mobile Jest suite.

## UTF-8 locale

Local iOS builds (`devbuild:ios`, `expo prebuild`, `eas build --local`) run `pod install`, and CocoaPods fails with a Ruby `Encoding::CompatibilityError` when the terminal's locale is not UTF-8. `devbuild:ios` sets one itself; for the others set one first, in the shell or its profile, and repeat this in app runbooks next to their local iOS build commands:

```sh
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
```

## From 4.x

1. Copy the [`devbuild-ios.mjs` template](templates/devbuild-ios.mjs) to `apps/mobile/scripts/devbuild-ios.mjs` and the [test example](templates/devbuild-ios.example-test.mjs) to `devbuild-ios.test.mjs` beside it, over the app's own copies. Point `ios` and `devbuild:ios` in `apps/mobile/package.json` at `node scripts/devbuild-ios.mjs`, and replace `expo run:ios` in the app's runbooks. A bare `--device` counts only iPhones; for an iPad, pass `--device <name|udid>`.
2. In `eas-local-build.yml` and `mobile-runtime.yml`, take the action pins from the [build](templates/eas-local-build.yml) and [runtime](templates/mobile-runtime.yml) templates. Keep `cache: pnpm`, and set `package-manager-cache: false` on a `setup-node` step whose job installs nothing (such as the production Convex drift check): `actions/setup-node` otherwise caches only for npm, or turns caching on from `packageManager`. An app-owned `github-script` step uses the injected `getOctokit`, never `require('@actions/github')`: v9 ships it as ESM only.
3. Move `EXPO_TOKEN`, and any other secret a build-workflow job holds, from the job's `env` to the steps that use it, as the [template](templates/eas-local-build.yml) does.
4. Export the `VARIANTS` array in the app's [fingerprint helper](templates/fingerprint.mjs), keeping the app's variant names, so the compatibility workflow checks every runtime.
5. Apps from before 2.5 also align the root `react`/`react-dom` pins with `apps/mobile` (or record the exception) and add the root's strictness flags to `apps/mobile/tsconfig.json`.
