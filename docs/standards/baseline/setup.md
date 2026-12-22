---
type: standard
kind: platform
description: Read when adopting the shared baseline or the toolkit in a new or existing repository.
version: 1.0.0
applies_to: [all]
---

# Baseline setup

One-time adoption steps for the [baseline](../baseline.md). Run from the repository root.

1. For a new web or Expo app, create it with the upstream scaffold, then follow [web](../web-baseline.md) or [mobile](../mobile-baseline.md); their scripts include this shared setup.
2. Install compatible Biome, TypeScript, and test dependencies first; setup adds scripts only for declared tools.
3. Run setup. Its header comment (`scripts/baseline.mjs`) lists what it creates and preserves.

   ```sh
   node scripts/baseline.mjs --dry-run
   node scripts/baseline.mjs --apply
   node scripts/check-project.mjs
   ```

   A non-pnpm lockfile blocks setup: review `pnpm import`, install, and remove the old lockfile only as an explicit package-manager migration.
4. `--ci` adds a workflow only when the required package scripts exist, and keeps an existing `ci.yml`. Inspect other workflows first to avoid duplicate checks. Add `node scripts/check-project.mjs --strict` to the `check` job once `check-project` shows no warnings; `--strict` does not read recorded exceptions, so leave it out while any exist.
5. Install or update the toolkit. Copy a reviewed `scripts/sync-devtools.mjs` once to bootstrap; it updates itself. Options, conflicts, interruption recovery, and upgrades from earlier updaters: [toolkit sync detail](toolkit.md).

   ```sh
   node scripts/sync-devtools.mjs --dry-run   # preview upstream changes
   node scripts/sync-devtools.mjs             # install or update everything
   node scripts/sync-devtools.mjs --check     # offline drift check
   npx skills add https://github.com/AppElent/developer-home/tree/main/toolkit/skills --skill '*' -a codex claude-code -g
   npx skills update
   ```
