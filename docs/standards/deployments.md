---
type: standard
kind: capability
description: Read when adding or changing how a web app and its backend deploy to staging or production, or how main reaches the shared dev backend.
version: 4.1.0
applies_to: [web, backend]
---

# Deployments

Shipped environments deploy from `main` through one workflow.

## Rules

- A shipping merge to `main` deploys staging when it exists, otherwise production. **Default:** a `production` job chains after staging and its smoke check ([releases](releases.md)).
- The [deploy workflow](deployments/templates/deploy.yml) calls the [deploy job](deployments/templates/deploy-web.yml) per environment and reruns CI (`uses:`), because admins can bypass required checks. `workflow_dispatch` is only a manual redeploy of `main` through the same chain, staging then production; `Guard ref` fails other refs.
- The production job always sets `environment: production`. Environments allow only `main`, with no reviewers or timers: approve (`RUNBOOK.md`) before merge or dispatch.
- Backend before Worker: `convex deploy` runs the web build through `--cmd`; seeds and migrations run before `wrangler deploy`.
- An app with `convex/migrations.ts` migrates production and shared dev after `convex deploy` ([Convex migrations](convex.md#migrations)); `Run migrations` fails on a failed, stale or unfinished migration; a rerun resumes. When staging shares production data, migrate only in production and make staging tolerate unfilled rows; a separate staging backend migrates too.
- Each target is a GitHub Environment with its own values from `env:apply <environment>` ([environments](environments.md)). Map each value to one name; never pick values by `github.event_name`.
- `Check environment` runs `env.mjs check <environment> --ci` and requires a `prod:` `CONVEX_DEPLOY_KEY`: a missing Environment secret falls back to a same-named repository secret.
- Set each secret only on the steps that use it, never on checkout, setup actions or `pnpm install`, which run third-party code; `check-project` warns on secrets other than `GITHUB_TOKEN` in workflow or job `env`.
- `@cloudflare/vite-plugin` reads `CLOUDFLARE_ENV` at build time and ignores `wrangler deploy --env`: build each non-production environment, `deploy:dev` included, with `CLOUDFLARE_ENV=<name>`, production with it empty (top-level Worker). Wrangler environments are `dev`, `staging`, `pr` (`check-project` warns on others); Workers are `<name>` in production, `<name>-<environment>` otherwise, previews `<name>-pr-<n>`.
- `Guard Worker name` fails when `dist/server/wrangler.json` names another Worker; else a staging deploy replaces production.
- `Smoke check` curls `SMOKE_URL`, else the workers.dev URL, retrying (`curl -f`), failing on no URL or HTTP error; redirects pass.
- Never re-run an older deploy run, even to roll back: it redeploys an old commit over newer schema and data. Instead revert the change on `main` and let that merge deploy: the chained production job takes it to production without a manual run. `Guard stale re-run` (`actions: read`) follows `Guard ref` in every deploy job, also the production job chained after staging, which "Re-run failed jobs" can re-run alone; it fails a re-run once a newer commit has its own push run.
- Deploys never cancel each other: `cancel-in-progress: false`, one `concurrency` group (`deploy`) for targets sharing a Convex backend. A newer run replaces a waiting one; a manual run from another ref gets its own group, never displacing `main`'s. `check-project` checks this, production jobs' environment and `github.event_name` picks.
- A shared Convex dev deployment gets `main`'s backend from [`convex-dev.yml`](deployments/templates/convex-dev.yml): backend-path pushes and dispatch on `main` only, group `deploy-dev`, no `needs` with deploy jobs, and a `Guard stale re-run` failing any re-run not at `main`'s head.
- The dev push uses the `dev` Environment and a Convex **dev** key from the app's Infisical folder; `Check dev key` requires `dev:<deployment>|`, so a personal key never receives `main`. The key never lands in `local`: a deploy key in `.env.local` makes the [local Convex guard](convex.md#local-agent-deployments) deny every agent-mode Convex command.
- **Default:** a `main` ruleset requires a PR and CI job `check`, blocks force pushes and deletion, and admins bypass only through a PR.
- **Default:** `deploy:<environment>` runs the deploy through `env.mjs exec <environment> --only github -- …` when CI is down.

## Implementation

[Setup](deployments/setup.md) and [checks](deployments/verify.md).
