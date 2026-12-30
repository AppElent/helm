---
type: standard
kind: platform
description: Read when setting up or changing an Expo Router app, its native configuration, or its EAS build profiles.
version: 5.1.1
applies_to: [mobile]
---

# Mobile baseline

[Setup](mobile-baseline/setup.md). Builds, TestFlight, OTA, fingerprints and CI builds: [mobile distribution](mobile-distribution.md).

## Rules

### Stack

- Expo, React Native, and Expo Router on the [shared baseline](baseline.md). Behavior tests use Jest with jest-expo and React Native Testing Library.
- Select packages with `pnpm exec expo install`; never copy another app's native dependency versions.
- On SDK 57+, [Expo Device Hub](https://github.com/expo/expo-device-hub) is the local simulator/emulator dashboard, a dev dependency of the Expo target. Older SDKs keep their workflow until a deliberate upgrade.
- One React: the root web package pins the exact `react` and `react-dom` the Expo SDK installs in `apps/mobile`. A different web version is a recorded exception naming the SDK upgrade that ends it.
- `apps/mobile/tsconfig.json` extends `expo/tsconfig.base` and keeps the root's strictness flags. Layout: [repository layout](repo-layout.md).

### UI

- Native navigation and platform controls sit behind app-owned component interfaces. Check the installed Expo UI skill for SDK-compatible `@expo/ui` controls before adding another control library. Validated forms use TanStack Form with Zod behind those interfaces.
- Colors, spacing, typography, and motion are semantic tokens; no web Tailwind/DOM layer in native screens.
- Large collections use a virtualized list; grouped native rows are not virtualized.

### Code boundaries

- Share domain logic through a workspace module only for real callers. Platform adapters, token storage, permissions, and native lifecycle stay in the mobile target. Native code never imports browser globals, DOM components, or server-only modules.
- Backend and auth choices, identities, themes, platforms, locales, and release profiles are project-owned. Existing apps keep tested adapters until a verified migration.
- Register app identity, scheme, EAS project, permissions, assets, and credentials deliberately.
- Wire [auth](auth.md) (including [session readiness](auth.md#session-readiness-and-protected-data)) and [i18n](i18n.md) through their native adapters.
- Route `EXPO_PUBLIC_*` values through [environments](environments.md). A physical device needs a device-reachable backend URL: its localhost is not the development machine.

### EAS profiles

- Starter `eas.json`: `development` (development client, internal distribution), `preview-internal` (ad hoc, `preview` channel), and `production` (remote version ownership). No store preview profile: TestFlight takes the production build. Review them before the first EAS build, map environments and channels explicitly, keep existing release profiles.
- CI sets `EXPO_TOKEN` only on the steps that use it ([template](mobile-baseline/templates/eas-local-build.yml)), so checkout, setup actions and install scripts never see it; `check-project` warns on secrets other than `GITHUB_TOKEN` in a workflow's or job's `env`.

### Local iOS builds

- `pnpm devbuild:ios` (or `pnpm ios`) runs the app's copy of the [`devbuild-ios.mjs` template](mobile-baseline/templates/devbuild-ios.mjs); its header documents the flags. Agents pass `--build-only`, because their simulators come from Simlock and `run-mobile.mjs up` installs the build ([mobile run](mobile-run.md#dev-client)).
- Never build with plain `expo run:ios` (`check-project` warns on it in a script): with a watch target, `@expo/cli` installs the watch app, or stops because a widget has no `Info.plist`. The template installs the phone app Xcode names.
- Change the template, not one app's copy: copies drifted before (APP-1306).
- `pod install` fails with a Ruby `Encoding::CompatibilityError` unless the locale is UTF-8 ([fix](mobile-baseline/setup.md#utf-8-locale)).

## Verify

- Types, app tests, and Expo dependency checks pass.
- A real development or internal build runs on a device or simulator: cold and warm launch, login and logout, navigation, keyboard, safe areas, scaling, offline and error states, and backend reachability. iOS simulator: [`scripts/run-mobile.mjs`](mobile-run.md). Verify native interactions natively, not by web screenshots ([iOS](ios-design.md), [Android](android-design.md)).
- Device Hub loads and the intended device connects.
- In a CI build log, the env of checkout, setup actions and `pnpm install` lists no `EXPO_TOKEN`.
- Report missing provider credentials or untested device paths as outstanding.

## Migration

From 5.0: adopt [fingerprint.mjs](mobile-baseline/templates/fingerprint.mjs) and run `fingerprint.mjs check` in CI.

From 4.x: [migration](mobile-baseline/setup.md#from-4x).
