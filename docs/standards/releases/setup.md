---
type: standard
kind: capability
description: One-time release setup for an app, its first store release, the Android switch, and how the changelog reads releases.
version: 1.0.0
applies_to: [web, backend, mobile]
---

# Release setup

Steps for the rules in [releases](../releases.md).

## Implementation

1. Deploy workflow: chain `production` after `staging` ([deployments](../deployments.md)); keep `workflow_dispatch` only as a manual redeploy of `main`.
2. Add the web `/version` endpoint returning `version`, `commit`, `environment`, deploy time and `convex` (the Convex deployment name the bundle calls); developer-home's `Fleet status` workflow reads it daily. Name Sentry releases `<app>@<version>+<short sha>` on web, Worker and OTA uploads, with `environment` set.
3. Add a scheduled `mobile-update-production` workflow with the daily gates, next to the preview update job. GitHub may start a scheduled run hours late or skip a day: to see whether today's update ran, find the latest scheduled run.
4. Tag `v<current version>` on the commit of the build in the store, and `ota-production` on the last production update's commit (or the store build's commit when none).
5. Show the OTA label in About/Settings, pass the short sha into the bundle, and use the label as the EAS update message.
6. Copy developer-home's `.github/pull_request_template.md` to `.github/pull_request_template.md`.

## First store release

- Confirm the mobile target has the shared [fingerprint config](../mobile-baseline/templates/fingerprint.config.js) with `SourceSkips.ExpoConfigVersions`. Without it, the version bump changes the runtime and cuts installed builds off from updates.
- Open the release PR with the next `MINOR` after the newest `v` tag (no tag yet: after `expo.version`).
- Let the production update workflow publish a hotfix branch: add a `ref` input that accepts `release/<version>` and start the run from `main`, so the `production` Environment stays limited to `main`.

## Android switch

While `ANDROID_ENABLED` is unset:

- the preview OTA and the daily production OTA publish iOS only;
- Mobile Build ignores the `build:android` label and a manual Android run;
- `pnpm builds build <app> <profile> android` refuses unless `ANDROID_ENABLED=true` is in the environment.

The Android code, `eas.json` profiles, fingerprint checks, and the `ota-*-android` tags stay, so turning Android back on needs no code change.

To re-enable, with the owner's go, per repository (`workouts`, `golf-app`, `gather`, `games`):

```sh
gh variable set ANDROID_ENABLED --body true --repo AppElent/<repo>
```

The next merge publishes the Android preview update when a preview build has the current Android fingerprint; otherwise its summary says a `preview-internal` rebuild is due. Production follows once the update soaked on preview. To pause again: `gh variable delete ANDROID_ENABLED --repo AppElent/<repo>`.

## How the changelog reads releases

`tools/changelog.mjs` (the `Changelog` workflow, daily) builds `changelog.json` from every PR merged into `main` across the apps and developer-home, for the Control Room.

- **Version:** the oldest `v<version>` tag whose commit contains the merge; before that, the next `MINOR` after the newest `v` tag (no tag yet: after `expo.version`), marked unreleased.
- **Stages**, each empty until reached: `web` (production `/version` runs a commit containing the merge), `preview` and `production` (the first OTA update on that channel containing it, with its label), `store` (the `v` tag).
- It reads the `ota-<channel>` or `ota-<channel>-<platform>` tags and the publish step, so both must change only on a real publish.
- It shows each PR's `## User-facing change` line and `## Screenshots`, falling back to the PR title. The title's Conventional Commit type sets new, fixed or faster; `chore`, `ci`, `docs`, `test`, `build`, `refactor`, `style` or a tooling scope mark it not user-facing.
- Screenshots go on the repository's `pr-assets` branch (under `<issue>/`) or a per-issue `pr-assets/<issue>` branch where those already exist (gather), one form per repository, since git cannot hold both; both link as `https://github.com/<owner>/<repo>/blob/pr-assets/<issue>/<file>.png?raw=true`.

## Verify

- A merge shows staging, then production, deploys in one run, both smoke checks green.
- About/Settings on the preview app shows the label of the newest preview update in `changelog.json` (`meta.apps.<app>.ota.preview.label`).
