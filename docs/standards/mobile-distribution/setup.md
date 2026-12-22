---
type: standard
kind: capability
version: 1.0.0
applies_to: [mobile]
description: One-time profile, signing, install, update-publishing and CI build setup for an app's iOS builds.
---

# Mobile distribution setup

Steps for the [mobile distribution standard](../mobile-distribution.md).

## Profiles

- `app.config.ts` sets name (`<App> Preview`, `<App> Dev`), scheme, bundle ID suffix (`.preview`, `.dev`) and icon from `APP_VARIANT`. Preview and Dev icons carry a badge baked into the image files (a blue PREVIEW or orange DEV band on iOS, a pill inside Android's adaptive-icon safe zone), because a launcher icon changes only with a rebuild.
- Native sign-in checks the bundle ID, and in-app-browser SSO returns to `<scheme>://<callback>`: register each bundle ID and allowlist each callback on the auth instance the variant uses (Preview and production: live; Dev: test). A missing one fails social sign-in while email sign-in still works.
- **Default:** add the [fingerprint config](../mobile-baseline/templates/fingerprint.config.js), so editing a `package.json` script does not cut builds off from updates. Adding it changes the fingerprint once: rebuild installed preview and production builds first. Keep the [baseline](../baseline.md) virtual-store path-length setting on every machine: autolinking paths enter the fingerprint.
- **Default:** add a root `.easignore` when the workspace holds local-only files (caches, exports, signing files). It replaces `.gitignore` for uploads, so repeat the ignores that matter.
- **Default:** add the [mobile runtime workflow](../mobile-baseline/templates/mobile-runtime.yml): it comments on each PR whether merging needs new builds or ships as an update; a changed fingerprint never fails the PR.

## First build

1. Register each phone once: `eas device:create`, or confirm a paired device with `xcrun devicectl list devices`. Internal distribution allows 100 devices per family per membership year; the ad hoc profile lasts as long as the distribution certificate (about a year).
2. Run the first build of each bundle ID interactively (`pnpm exec eas build -p ios --profile preview-internal`): its Apple login creates the ad hoc profile, after which `--non-interactive` builds work. Repeat after adding a device or an app extension (widgets, Live Activities, share or notification extensions): an extension has its own bundle ID (`<bundle>.<Target>`) and profile, so non-interactive builds fail with "couldn't find any credentials suitable for internal distribution" until then.
3. An agent cannot show its terminal: it hands the owner the exact command (working directory, profile, `--output` path, `SENTRY_DISABLE_AUTO_UPLOAD=true` where needed), waits for the `.ipa`, then records (`builds.mjs record`) and installs it.

## Install

```sh
pnpm exec eas build -p ios --profile preview-internal --local --output dist/preview.ipa
xcrun devicectl device install app --device <udid> dist/preview.ipa   # phone unlocked
```

For a cloud build, download the `.ipa` or tap Install on the build page on the phone. When the owner's phone is paired and unlocked, an agent may install a finished `preview-internal` build with `devicectl`. A failed install is one report line and never holds the build or the issue; the owner installs later.

## Publish updates

Copy [fingerprint.mjs](../mobile-baseline/templates/fingerprint.mjs) and the [publish wrapper](../mobile-baseline/templates/publish-update.mjs) into the mobile target's `scripts/`, add the `mobile:update:<channel>` scripts from its header (the channel sets `APP_VARIANT`, `--environment` and the source-map upload), and publish with `pnpm mobile:update:preview --message "<what changed>"`.

`pnpm builds build` seeds the preview channel after a clean-checkout build while `origin/main` still equals the built commit: the app's forceable `mobile-update.yml` (`-f force=true`), else `pnpm mobile:update:preview --without-build --platform <platform>` (`--no-seed` skips it). Only a forced production run after Eric's go seeds a production-channel build. Custom release tooling can use the [OTA guard example](../mobile-baseline/examples/ota-guard.ts).

## Which build

| Need | Profile | Install |
| --- | --- | --- |
| Live reload from the Mac | `development` | `devicectl` or EAS link |
| Own phone, daily use | `preview-internal` | `devicectl` or EAS link |
| Testers, release candidate, store | `production` | TestFlight (internal; external or public link after Beta App Review), then App Store |
