---
type: standard
kind: platform
description: Read when setting up or changing repository, package-manager, formatter, type, test, or CI configuration, or when installing or updating the toolkit.
version: 2.10.0
applies_to: [all]
---

# Shared baseline

Every JavaScript/TypeScript repository uses the same package manager, checks, and CI gates, with app-owned layout.

## Rules

- New JavaScript/TypeScript apps use pnpm, TypeScript, and Biome. Versions and formatter options live in configuration.
- Commit the lockfile. CI installs it frozen and runs the affected targets' lint/format, types, tests, and build.
- Existing test runners stay: Vitest on [web](web-baseline.md), Jest with Expo support on [mobile](mobile-baseline.md).
- Layout, package names, and deployment identities are project-owned.

### Dependencies

- Start `pnpm-workspace.yaml` from the [template](baseline/templates/pnpm-workspace.yaml): `minimumReleaseAge: 4320`, an `allowBuilds` ledger where every entry carries its reason, `virtualStoreDirMaxLength: 60`, and `verifyDepsBeforeRun: install`. A cooldown exemption names its date and reason.
- Approve build scripts only for native builds the dependency graph actually requires.
- A security override needs a demonstrated advisory and a compatible resolution. Never copy overrides from another app.
- Every dependency has an explicit version or semver range. Never `latest`, `*`, or a dist-tag; the lockfile pins what installs. Use `expo install` versions for SDK packages.
- One TypeScript channel: `typescript` from npm on the 6.0 line (`~6.0.x`, or an exact `6.0.x` pin), with no npm aliases. No `@typescript/native` and no alias to `@typescript/typescript6`: toolkit checks use the 6.0 compiler API, and Expo and Vite target 6.0. Move every app to 7 in one coordinated change.

### Configuration

- Every tsconfig keeps the root's strictness: `strict`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedSideEffectImports`. `noUncheckedIndexedAccess`: optional, per app, all targets at once.
- New TypeScript configuration comes from the framework scaffold. Never overwrite a framework-specific tsconfig with a generic one.
- Merge the [Biome fragment](baseline/templates/biome.fragment.json) into `biome.json`: tabs and double quotes; in `apps/mobile`, `noReactNativeRawText` (skipping the app's `AppText`) and `noRestrictedImports` that sends Convex query hooks through `src/convex/query-cache` ([Convex query caching](convex-query-caching.md)).
- Every repository has a root `verify` script that chains check, typecheck, and tests for every target (web, core, mobile, including mobile Jest when present). Agents run it before they report done, and CI runs the same command.
- CI starts from the [shared workflow](baseline/templates/ci.yml): env:check, `pnpm verify`, and build. The job is named `check`, the status check a `main` ruleset requires ([deployments](deployments.md)). Monorepos apply root settings once and run target-specific workflows in the target's working directory. An optional [lefthook pre-commit](baseline/templates/lefthook.yml) runs `biome check --staged`.

### Compatibility evidence

Use the [compatibility workflow](baseline/templates/breaking.yml) for advisory evidence on every app PR. Keep the required `check` job. A pass cannot authorize a merge, assess auth, payments or secrets, or prove that a migration ran. The comparison loads app code. Run it only in disposable checkouts without credentials, with dependencies installed separately in each. The write job reads data only and uses the base reporter. Loaded PR code can forge its own output and other workflows can imitate bot comments, so owners must verify the workflow and diff independently.

| Check | Evidence |
| --- | --- |
| `schema_additive` | Convex tables may gain indexes and optional fields. Removed tables, fields or indexes, required additions and narrower types fail. A wider union or a required field becoming optional is unknown. |
| `no_api_removal` | Public Convex module exports and registered MCP tools retain their names and argument keys. New required arguments fail. Review argument types, returns and behavior separately. |
| `no_required_env_added` | New entries must be optional. Existing entries cannot become required or acquire destinations. |
| `no_native_change` | The mobile fingerprint matches per variant and platform. |
| `migration_present` | Schema is additive or `convex/migrations.ts` changed, including component migrations. Without a migration change, a failed schema fails and an unknown schema, such as a wider union, is unknown: decide in review whether existing data needs a migration. Verify the migration covers the change in review. |

Missing components pass with evidence. Read failures and unsupported layouts give unknown. Editing the checker, its workflow or the fingerprint helper invalidates the report. Forks and Dependabot get no write job.

The comment names the head and base commits it compared. If either moved during the run it reports unknown; re-run the latest run that was not skipped to compare with the current base. A later change on the base branch does not update the comment, so check the base it names.

For each code review, report `breaking` as `none` or name the affected client and what breaks. Include `quotes` with exact changed lines including their leading `+` or `-`. Missing or unmatched lines give unknown. With two reviewers both must clear the same head. Without review, compatibility cannot pass.

### Toolkit

- Install and update the toolkit with `scripts/sync-devtools.mjs` (Node 22.15+, GitHub CLI authenticated for AppElent/developer-home). Commit installed files and `.appelent/devtools.json`.
- Never edit toolkit-owned files in the project: change them upstream.
- Sync never runs downloaded code, provisions resources, enables a capability, or migrates application code. Review changed scripts before running them.
- After an update, apply the migration notes of changed standards you use, then run the app's checks.
- Install skills separately with the skills CLI.

## Implementation

Run from the repository root.

1. For a new web or Expo app, create it with the upstream scaffold, then follow [web](web-baseline.md) or [mobile](mobile-baseline.md); their scripts include this shared setup.
2. Install compatible Biome, TypeScript, and test dependencies first; setup adds scripts only for declared tools.
3. Run setup. Its header comment (`scripts/baseline.mjs`) lists what it creates and preserves.

   ```sh
   node scripts/baseline.mjs --dry-run
   node scripts/baseline.mjs --apply
   node scripts/check-project.mjs
   ```

   A non-pnpm lockfile blocks setup: review `pnpm import`, install, and remove the old lockfile only as an explicit package-manager migration.
4. `--ci` adds a workflow only when the required package scripts exist, and keeps an existing `ci.yml`. Inspect other workflows first to avoid duplicate checks.
5. Install or update the toolkit. Copy a reviewed `scripts/sync-devtools.mjs` once to bootstrap; it updates itself. Options, conflicts, interruption recovery, and upgrades from earlier updaters: [toolkit sync detail](baseline/toolkit.md).

   ```sh
   node scripts/sync-devtools.mjs --dry-run   # preview upstream changes
   node scripts/sync-devtools.mjs             # install or update everything
   node scripts/sync-devtools.mjs --check     # offline drift check
   npx skills add https://github.com/AppElent/developer-home/tree/main/toolkit/skills --skill '*' -a codex claude-code -g
   npx skills update
   ```

## Verify

- `node scripts/sync-devtools.mjs --check` passes.
- `node scripts/check-project.mjs` passes with no warnings. It reads package, CI, Wrangler, and routing metadata only: no app code, dotenv values, or provider calls. Besides routing files, it warns on `*`, empty, and dist-tag ranges (a `*` peer dependency is fine), npm aliases (except `react-native` aliased to one exact `react-native-tvos` version such as `npm:react-native-tvos@0.88.1-0`, for an Apple TV app; `^`, `~`, and dist-tags warn), `@typescript/native`, a `typescript` range off the 6.0 line, a CI workflow without a block-style `check` job or whose `check` job sets `name:` or a `strategy`, Wrangler environments other than `dev`, `staging`, and `pr`, and a `wrangler.toml`. Once it is clean, CI's `check` job runs `node scripts/check-project.mjs --strict`, which fails on warnings, so new drift blocks the pull request.
- Install, check, typecheck, test, and build pass for every target.

## Migration

From 2.9: in `.github/workflows/ci.yml` and `.github/workflows/breaking.yml`, move the action pins to the templates' current majors: `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`, `actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0`, `pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1` and `actions/github-script@3a2844b7e9c422d3c10d287c895573f7108da1b3 # v9.0.0`. Keep `cache: pnpm`, and `package-manager-cache: false` where no install runs: since v6, `actions/setup-node` turns on caching by itself only for npm, so a pnpm job caches only through `cache: pnpm`. If an app-owned `github-script` step calls `require('@actions/github')` or declares `const getOctokit`, use the injected `getOctokit` instead: v9 ships `@actions/github` as ESM only. `actions/checkout` v7 refuses to check out fork code in `pull_request_target` and `workflow_run` workflows; the templates use neither. Keep app-owned pins and steps. `scripts/baseline.mjs` writes the same pins into a new `ci.yml`.

From 2.8: in `.github/workflows/ci.yml` and `.github/workflows/breaking.yml`, replace the Node 20 action pins (`actions/checkout` v4, `actions/setup-node` v4, `pnpm/action-setup` v4, `actions/github-script` v7) with the templates' Node 24 pins: `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0`, `actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444 # v5.0.0`, `pnpm/action-setup@fc06bc1257f339d1d5d8b3a19a8cae5388b55320 # v5.0.0` and `actions/github-script@ed597411d8f924073f98dfc5c65a23a2325f34cd # v8.0.0`. Add `package-manager-cache: false` to the `setup-node` step in `breaking.yml`'s `compare` job: `actions/setup-node` v5 turns on dependency caching when `package.json` has a `packageManager` field, and that job checks out into `base/` and `head/`, so the root has no lockfile to cache. Keep app-owned pins and steps. `scripts/baseline.mjs` now writes the same pins into a new `ci.yml`.

From 2.7: sync the toolkit. `migration_present` now reports unknown instead of fail when the schema result is unknown and no migration changed. Update project notes that describe the old result. The PR that syncs the checker reports its own comparison as unavailable.

From 2.6.1: sync the toolkit first, so `scripts/breaking.mjs` on the base exports `reported`. Then, in a separate PR, update an existing `.github/workflows/breaking.yml` from the [template](baseline/templates/breaking.yml): the `edited` trigger, the concurrency group, both job conditions, the `base` output, the two checkouts in `compare`, the `merge` step that replaces `parents`, and the `BASE` variable and script in `comment`. Change `steps.parents.outputs.match` to `steps.merge.outputs.clean` in every step, including steps the app added. Pin each action to a commit with a version comment, with `pnpm/action-setup` at v5.0.0 or newer. Keep app-owned pins and build steps.

From 2.6.0: in an existing `.github/workflows/breaking.yml`, add the template's `if: steps.parents.outputs.match == 'true'` to every step between the `parents` and `compare` steps, including steps the app added, and read `c.user?.login` in the comment script. The sync updates only the copy under `docs/standards/`.

From 2.5: sync the toolkit first so `scripts/breaking.mjs` exists on the base. Copy [breaking.yml](baseline/templates/breaking.yml) to `.github/workflows/breaking.yml` in a separate PR. Keep the mobile runtime report for its detailed source list. Use Node 24, the root TypeScript dependency, `convex/schema.ts`, the exported `*_MCP_TOOLS` array of imported tool lists in `src/lib/mcp/server.ts`, `ENTRIES` in `env.manifest.ts` and the [mobile fingerprint helper](mobile-baseline/templates/fingerprint.mjs) in `apps/mobile/scripts/` with exported `VARIANTS` and `PLATFORMS`. Run `node base/scripts/breaking.mjs base head` from the directory containing both installed checkouts.

From 2.4: if an Apple TV app aliases `react-native` with a `^` or `~` range, name the exact `react-native-tvos` version instead.

From 2.3: add a root `verify` script that chains check, typecheck, and tests for every target, then replace the separate check, typecheck, and test steps in CI with `pnpm verify`. Keep `env:check`, `check-project.mjs --strict`, and build as their own steps.

From 2.2: rename the CI gate job to `check` and update any ruleset or factory setting that names the old id. Run `node scripts/check-project.mjs` and fix its new warnings, or record each one as an exception; add `node scripts/check-project.mjs --strict` to the `check` job only once no warnings remain. `--strict` does not read recorded exceptions, so leave it out while any exist.

From 2.1: compare `pnpm-workspace.yaml`, `biome.json`, and CI with the templates and add what is missing. Replace `latest` ranges with the installed versions. Add the root's strictness flags to `apps/mobile/tsconfig.json` and fix what they report. Record existing differences, such as another formatter style or an aliased TypeScript, as exceptions until they are migrated.
