---
type: standard
kind: platform
description: Onboard an app to the environments standard, wire its scripts, CI and env guard, or migrate from an older version.
version: 1.0.0
applies_to: [all]
---

# Environments setup

Supporting detail for the [environments standard](../environments.md).

## Onboard an app

1. Copy the [example manifest](examples/env.manifest.ts) to the app root and set
   `appName`, `source.paths` (later folders win), `convex`, `worker`, `mobile`, and
   `github.repository`. List only the environments the app deploys.
2. The manifest is trusted code run after Node's type stripping: keep it
   self-contained, use `import type` only, and avoid enums, namespaces, and parameter
   properties.
3. Write `.infisical.json` (project reference, no secrets) and authenticate the
   provider CLIs the operation uses. Node 22.15+.
4. Add the five scripts, each `node scripts/env.mjs <command>`. Wrap local deploys
   and OTA publishes:
   - `deploy:<environment>`: `node scripts/env.mjs exec <environment> --only github -- <deploy command>`
   - `mobile:update:<channel>`: `node scripts/env.mjs exec <environment> --only eas -- <publish command>`; the `preview` channel's environment is `staging`.
5. Keep `.appelent/env-state.json` and `.appelent/env.lock/` out of Git.
6. Run from the app root:

   ```sh
   pnpm env:generate                 # .env.example from the manifest
   pnpm env:check                    # manifest only; no credentials
   pnpm env:plan local
   pnpm env:apply local --only file
   pnpm env:apply preview --only worker --pr 12
   ```

## CI

- Workflows map preview values back from repository scope:
  `NAME: ${{ secrets.PREVIEW_NAME }}`. Values sit in the step env under their
  variable names, only on the steps that use them ([deployments](../deployments.md)).
- Without `INFISICAL_TOKEN`, `check <environment> --ci` only verifies that every
  GitHub-routed name is set, and `apply <environment> --ci` reads values from the step
  env. With a machine identity as `INFISICAL_TOKEN`, CI loads the source and compares.

## Agent permissions and env guard

1. In `.claude/settings.json`, allow `pnpm env:check`, `pnpm env:check:*`,
   `pnpm env:plan:*`, `pnpm env:generate`, and `pnpm env:apply <environment>:*` for
   each environment the app has. Never allow `env:exec`.
2. Copy [`env-guard.mjs`](env-guard.mjs) to `.claude/hooks/` and register it as a
   `PreToolUse` hook with matcher `Bash`:
   `node "$CLAUDE_PROJECT_DIR/.claude/hooks/env-guard.mjs"`. Its `allowedShape` and wrapper
   checks define what it allows (`apply`/`plan` with an environment, `check`, `generate --dry-run|--json`; no `--prune`, `--yes`, `--path`). Only `check` may keep a `cd <path>;` prefix and a `2>&1 | tail|head` suffix; `pnpm --dir`/`-C <path>` (no `..`) works for `check`, `plan` and `generate`; `apply` stays a bare command;
   `tests/env-guard.test.mjs` covers them.

## Hazards when applying

- EAS's `--value` argument is visible to local process inspection while it runs.
- `env:apply production --only worker` may publish a Worker version.

## Migration

From 4.x: recopy the env guard if the app's copy predates 4.3.3; older guards fail
open through symlinks. Nothing else changed.
