---
type: standard
kind: capability
description: Read when adding or changing how a web app and its backend deploy to staging or production, or how main reaches the shared dev backend and dev Worker.
version: 4.9.0
applies_to: [web, backend]
---

# Deployments

One workflow deploys from `main`.

From 4.3.0, web deploy jobs copy `Guard stale re-run` from `deploy-web.yml`; from 4.4.0, chained non-web jobs from `deploy-chained.yml`. From 4.6.0, `check-project` [runs both](deployments/verify.md#re-run-guard-check); 4.8.0, `Guard ref`; 4.9.0, `if:`-gated deploy jobs.

## Rules

- A shipping merge to `main` deploys staging when it exists, otherwise production. **Default:** a `production` job chains after staging and its smoke check ([releases](releases.md)).
- The [deploy workflow](deployments/templates/deploy.yml) calls the [deploy job](deployments/templates/deploy-web.yml) per environment and reruns CI (`uses:`), which admins can bypass. `workflow_dispatch` is only a manual redeploy of `main` through the same chain, staging then production; `Guard ref` refuses other refs case-sensitively.
- The production job always sets `environment: production`. Environments allow only `main`, without reviewers or timers: approve before merge or dispatch.
- Backend before Worker: `convex deploy` runs the web build through `--cmd`; seeds and migrations run before `wrangler deploy`.
- With `convex/migrations.ts`, [migrate](convex.md#migrations) production, separate staging and shared dev after `convex deploy`. Staging sharing production data skips them, tolerating unfilled rows. Failed, stale or unfinished migrations fail the step. Reruns resume.
- `Run migrations` needs [setup's](deployments/setup.md#deploy-workflow) deploy-key permissions.
- Each target is a GitHub Environment with its own values from `env:apply <environment>` ([environments](environments.md)). Map each value to one name; never pick values by `github.event_name`.
- `Check environment` runs `env.mjs check <environment> --ci` and requires a `prod:` `CONVEX_DEPLOY_KEY`: a missing Environment secret falls back to the repository's.
- Set each secret only on steps using it, never checkout, setup actions or `pnpm install`; `check-project` warns on secrets other than `GITHUB_TOKEN` in workflow or job `env`.
- `@cloudflare/vite-plugin` reads `CLOUDFLARE_ENV` at build time and ignores `wrangler deploy --env`: build each non-production environment, `deploy:dev` included, with `CLOUDFLARE_ENV=<name>`, production with it empty. Wrangler environments are `dev`, `staging`, `pr` (`check-project` warns on others); Workers are `<name>` in production, `<name>-<environment>` otherwise ([dev](deployments/setup.md#dev-worker)), previews `<name>-pr-<n>`.
- `Guard Worker name` fails when `dist/server/wrangler.json` names another Worker.
- `Smoke check` curls `SMOKE_URL`, else workers.dev, retrying; no URL or HTTP errors fail, redirects pass.
- Never retry older deployments; revert the change on `main` and let that merge deploy: the chained production job takes it to production without a manual run. `Guard stale re-run` (`actions: read`) follows `Guard ref` in every deploy job, including the production job chained after staging. It refuses retries on empty or unreadable push history or newer commits' pushes.
- A non-web job chained after production (mobile OTA) follows [`deploy-chained.yml`](deployments/templates/deploy-chained.yml): the guard first (`working-directory: .`), `actions: read` on caller and job. From Deploy it checks push runs; a manual run of its own workflow, which has none, re-runs only at `main`'s head.
- Deploys never cancel each other: `cancel-in-progress: false`, one `concurrency` group (`deploy`) for targets sharing a Convex backend. A newer run replaces a waiting one; other refs' runs get their own group; `github.ref_protected` excludes `Main` ([exceptions](deployments/templates/deploy.yml)). `check-project` checks this, production environments and event picks.
- A shared Convex dev deployment gets `main`'s backend from [`convex-dev.yml`](deployments/templates/convex-dev.yml): backend-path pushes and dispatch on `main` only, group `deploy-dev`, no `needs` with deploy jobs, and a `Guard stale re-run` failing any re-run not at `main`'s head.
- The dev push uses the `dev` Environment and a Convex **dev** key from the app's Infisical folder; `Check dev key` requires `dev:<deployment>|`, so a personal key never receives `main`. It never lands in `local`; in `.env.local` the [local Convex guard](convex.md#local-agent-deployments) denies agent-mode Convex commands.
- **Default:** one `main` ruleset (no classic protection) requires a PR and `check`, blocks force pushes and deletion; admins bypass only via PR.
- **Default:** `deploy:<environment>` deploys through `env.mjs exec <environment> --only github -- …` when CI is down.

## Implementation

[Setup](deployments/setup.md) and [checks](deployments/verify.md).
