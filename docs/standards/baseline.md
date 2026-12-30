---
type: standard
kind: platform
description: Read when setting up or changing repository, package-manager, formatter, type, test, or CI configuration, or when installing or updating the toolkit.
version: 3.3.0
applies_to: [all]
---

# Shared baseline

JS/TS repositories share tooling and CI gates; layout, package names, and deployment identities stay project-owned ([layout](repo-layout.md)).

## Rules

- New apps use pnpm, TypeScript, and Biome. Test runners: Vitest on [web](web-baseline.md), Jest with Expo support on [mobile](mobile-baseline.md).
- Commit the lockfile; CI installs it frozen.

### Dependencies

- Start `pnpm-workspace.yaml` from the [template](baseline/templates/pnpm-workspace.yaml) (`minimumReleaseAge: 4320`, `allowBuilds`, `virtualStoreDirMaxLength: 60`, `verifyDepsBeforeRun: install`). Approve build scripts only for native builds the graph requires. Every `allowBuilds` entry and cooldown exemption carries its reason, an exemption also its date.
- A security override needs a demonstrated advisory and a compatible resolution. Never copy overrides from another app.
- Every dependency has an explicit version or semver range, never `latest`, `*` or a dist-tag; the lockfile pins what installs. SDK packages take `expo install` versions. `check-project` warns on `*` (peers excepted), empty, and dist-tag ranges and npm aliases (except `react-native` as one exact `react-native-tvos` version, for Apple TV), not Git or URL specs.
- `typescript` stays on 6.0 (`~6.0.x` or exact), which toolkit checks, Expo, and Vite need. `check-project` warns on another range and `@typescript/native`. Move all apps to 7 together.

### Configuration

- Every tsconfig keeps the root's `strict`, `noUnusedLocals`, `noUnusedParameters`, and `noUncheckedSideEffectImports`. `noUncheckedIndexedAccess` is optional per app, for all targets at once.
- New tsconfigs come from the framework scaffold; never replace one with a generic one.
- Merge the [Biome fragment](baseline/templates/biome.fragment.json) into `biome.json`; in `apps/mobile` it forbids raw text outside `AppText` and sends Convex query hooks through `src/convex/query-cache` ([caching](convex-query-caching.md)).
- A root `verify` script runs check (lint/format), typecheck, and every target's tests, mobile Jest included; agents ([verification](verification.md)) and CI run it.
- CI starts from the [shared workflow](baseline/templates/ci.yml): env:check, `pnpm verify`, build. Its `check` job is the `main` ruleset's required status check ([deployments](deployments.md)); `check-project` warns if it is missing or renamed by `name:` or a `strategy`. Monorepos apply root settings once and run each target's workflow in its directory.
- An optional [lefthook pre-commit](baseline/templates/lefthook.yml) runs `biome check --staged`.

### Compatibility evidence

- Existing Convex tables gain only indexes and optional fields, existing public functions and MCP tools only optional arguments; new env entries are optional. Removing or narrowing a table, field, index, export, MCP tool or argument key breaks clients. Review argument types, returns and behavior separately ([checks](baseline/compatibility.md)). App PRs run the [compatibility workflow](baseline/templates/breaking.yml) as advisory evidence. A pass never authorizes a merge, assesses auth, payments or secrets, or proves a migration ran.
- The comparison loads app code: run it only in disposable, credential-free checkouts, each installing separately. The write job reads data only and uses the base reporter. PR code can forge its output and other workflows can imitate bot comments: owners check the workflow and diff themselves.
- Editing the checker, its workflow, or the fingerprint helper invalidates its report. Forks and Dependabot get no write job.
- Code reviews report `breaking` with quotes ([review](baseline/compatibility.md#code-review)); without review, compatibility cannot pass.

### Toolkit

- Install and update with `scripts/sync-devtools.mjs` (Node 22.19+, `gh` authenticated for AppElent/developer-home; [detail](baseline/toolkit.md)). Commit installed files and `.appelent/devtools.json`.
- Change toolkit-owned files upstream, never in the project.
- Sync never runs downloaded code, provisions resources, enables capabilities, or migrates app code. Review changed scripts before running them.
- After an update, apply changed standards' migration notes and run checks.

## Implementation

Adopt it with [baseline setup](baseline/setup.md), skills included.

## Verify

- `node scripts/sync-devtools.mjs --check` passes.
- `node scripts/check-project.mjs` shows no warnings (metadata, source, deploy guards; never dotenv values); CI runs it with `--strict`.
- Install, check, typecheck, test, and build pass for every target.

## Migration

From 2.x–3.2: sync, fix `check-project` warnings, keep root `typescript`.
