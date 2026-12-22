---
type: standard
kind: platform
description: Read when adding, routing, or checking environment variables and secrets.
version: 5.0.0
applies_to: [all]
---

# Environments

Onboarding and migration: [setup](environments/setup.md).

## Rules

### Environments and tiers

- Use only these names; `env:check` warns otherwise:

  | Environment | What it is | Infisical |
  | --- | --- | --- |
  | `local` | Machine and worktrees | `dev` |
  | `dev` | Shared dev backend | `dev` |
  | `preview` | Web PR previews | `staging` |
  | `staging` | Release candidate, installed preview app | `prod` |
  | `production` | Production | `prod` |

- Long-lived environments (the preview app too) read `prod`.
- Auth follows the tier ([auth](auth.md)). Clerk production signs in only
  on its domain and subdomains, so staging web needs such a host.
- `env:apply staging` writes EAS `preview`, so an app with a mobile preview build
  lists `staging` even without a staging web; `env:check` warns on an EAS `preview`
  landing.
- Test-user values (`TEST_USER` names) land only in `local` and `dev`; check warns,
  plan, apply and exec refuse.
- `staging` and `production` share `prod`, so a differing value gets its own key
  (`convex-staging-deploy-key`).
- The preview app gets backend changes only with a production deploy; keep clients
  compatible with deployed functions.

### Routing

- `env.manifest.ts` holds only data;
  `scripts/lib/env/routing.mjs` picks each destination and `env:plan` shows it.
- **Default:** no `placementsFor`, `CONSUMERS` or source mapping. Change one
  destination with `ENV_CONFIG.routes[consumer][environment]` and record an exception.
- GitHub repository scope holds only `PREVIEW_<name>` values, so a missing
  Environment secret never falls back to a preview value.
- Workflows read secrets from `secrets.`, public values from `vars.`.
- Deployed environments read from their destination, never a
  `.env.<environment>.local` file.
- `VITE_` and `EXPO_PUBLIC_` values are public: `env:check` fails a secret routed to
  a client.
- Never hand-edit generated dotenv files; change the manifest. `env:apply` won't
  overwrite a file lacking its ownership marker.
- Worktrees get local values from [workspaces](workspaces.md), never copied
  dotenv files.

### Commands and safety

- Every app has exactly `env:check`, `env:plan`, `env:apply`, `env:generate` and
  `env:exec`.
- A local command that needs deployed values runs through `env:exec`, which blanks unsupplied
  local-file names so `.env.local` values can't leak into a build.
- Plans and diagnostics show names and destinations, never values. Missing required
  values block; empty ones are skipped.
- `--prune` removes only engine-owned keys; production pruning needs confirmation.
- Provider writes are not atomic: after a partial failure, `plan` before
  retrying. Applying a Worker secret may publish a Worker version.

### Agents

- The owner sets values in Infisical; the agent runs `env:apply` and
  `env:check` (a preview Worker needs `--pr <n>` on both, else its values are
  skipped), verifying the consumer when a provider confirms names only.
- An agent never reads, prints, copies or writes a secret value, never writes to
  Infisical, and never generates a key in a portal. For a missing value it gives the
  owner the `infisicalKey`, tier, folder, source and an estimate.
- Applying `staging` or `production` changes production configuration. When the
  guard or auto mode denies an apply, the agent asks the owner and stops, never
  working around it (another spelling, `env:exec`, a provider CLI, copying values).
- Applying needs `infisical login` on the owner's Mac (not cloud sessions).
- `.claude/settings.json` allows `env:check`, `env:plan`, `env:generate` and
  `env:apply <environment>` unprompted only alongside the
  [env guard](environments/env-guard.mjs) hook, which denies other shapes.
- `env:exec` is never allowed: it runs any command with the secrets (guard gap: APP-1997).

## Verify

- `pnpm env:check` reports no errors and no `environment.nonstandard`, `source.nonstandard` or `landing.test-user` warnings.
- After `env:apply staging`, EAS `preview` holds `pk_live_` and the production
  backend URL; preview, local and dev hold `pk_test_`.
- `git ls-files '*.env*'` lists only `.env.example` files.
