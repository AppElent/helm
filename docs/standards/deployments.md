---
type: standard
kind: capability
description: Read when adding or changing how a web app and its backend deploy to staging or production, or how main reaches the shared dev backend.
version: 1.5.0
applies_to: [web, backend]
---

# Deployments

Shipped environments deploy from `main` through one workflow, with the backend first and values scoped per environment, so no deploy depends on a laptop.

## Rules

- A merge to `main` deploys the first shipped environment: staging when it exists, otherwise production. **Default:** a `production` job chains after staging (`needs` the staging job, `environment: production`, ref `main` only), so every merge reaches production once staging and its smoke check pass ([releases](releases.md)). A `workflow_dispatch` on the same workflow stays only as a manual redeploy of `main`; fail loudly on any other ref.
- After `wrangler deploy`, smoke-check the deployed origin with `curl` and fail the job when the URL is missing or the status is not success. Retry a few times. `SMOKE_URL` on the GitHub Environment is the custom domain; when it is empty, use the workers.dev URL wrangler printed. Until a workflow has this step, the person shipping runs the same curl.
- The production job always sets `environment: production`. Environments restrict which branches can deploy (production: `main` only) and carry no required reviewers or wait timers: no run waits for a person in the Actions UI. When a deploy needs the owner's approval, the manager asks for it on a decision card in the Developer Home project chat before merging or dispatching (see the runbook). Do not add reviewer gates, and do not drop `environment:`.
- Deploy the backend before the Worker that calls it: `convex deploy` runs the web build through `--cmd`, then `wrangler deploy`. Run seeds and other backend steps before the Worker step.
- Each target is a GitHub Environment holding its own secrets and variables, written by `env:apply <environment>` from the manifest ([environments](environments.md)). The workflow names each value once and never selects values with `github.event_name` expressions.
- Check the environment before anything ships: `env.mjs check <environment> --ci`, plus a `prod:` prefix check on `CONVEX_DEPLOY_KEY`. A missing Environment secret falls back to a repository secret of the same name; repository scope holds only `PREVIEW_` names ([environments](environments.md)), and the prefix check catches a repository that still has an unprefixed preview key.
- With `@cloudflare/vite-plugin`, the build picks the Wrangler environment: it reads `CLOUDFLARE_ENV` at build time and writes the resolved Worker into `dist/server/wrangler.json`, which `wrangler deploy` follows; `wrangler deploy --env <name>` is ignored. Build each environment with `CLOUDFLARE_ENV=<name>`, including in package scripts such as `deploy:dev`. Wrangler environments use the standard names (`dev`, `staging`, and `pr` for previews), so Workers are `<name>-<environment>`, matching [environments](environments.md) routing.
- The deploy job compares the built Worker name (`jq -r .name dist/server/wrangler.json`) with the target it expects and fails on a mismatch. Without that check, a staging deploy silently replaces the production Worker.
- Deploys never cancel each other: `concurrency` per target with `cancel-in-progress: false`.
- A Convex app with a shared dev deployment pushes `main`'s backend there after every merge that changes it, so dev catches up with `main` after each backend merge. The push is its own workflow ([template](deployments/templates/convex-dev.yml)): `push` to `main` with a paths filter on the backend (the Convex folder, `convex.json`, every workspace package its functions import, the lockfile), `workflow_dispatch` for a manual rerun of `main` only, `concurrency` group `deploy-dev` with `cancel-in-progress: false`, and no `needs` on, or from, the staging or production jobs.
- The dev push runs in the `dev` GitHub Environment with a Convex **dev** deploy key as `CONVEX_DEPLOY_KEY`, from Infisical `dev`, written by `env:apply dev --only github` ([environments](environments.md)). It fails with an `::error::` before installing anything when the key is missing or does not start with `dev:`. The key never lands in `local`: a deploy key in `.env.local` makes the [local Convex guard](convex.md#local-agent-deployments) deny every Convex command.
- Rerun the CI checks in the deploy workflow (`uses:` the CI workflow), because admins can bypass required checks.
- **Default:** a `main` ruleset requires a pull request and the CI job `check`, blocks force pushes and deletion, and lets admins bypass only through a pull request.
- **Default:** a local `deploy:<environment>` script runs the same deploy command with values from Infisical (`env.mjs exec <environment> --only github -- …`), for when CI is unavailable.

## Implementation

1. Adapt the [workflow template](deployments/templates/deploy.yml). Add `workflow_call:` to the CI workflow and drop its `push: main` trigger, which the deploy now covers. Chain production after staging. Set `SMOKE_URL` on each GitHub Environment that serves a custom domain.
2. In the manifest, land build values on `vite-build` and deploy credentials on `workflow` for each deployed environment; the shared routing writes both to that GitHub Environment. Mark `VITE_CONVEX_URL` `suppliedIn` those environments by `convex deploy --cmd-url-env-var-name CONVEX_URL`.
3. Create a production deploy key in the Convex dashboard, store it in Infisical, create the Environment (`gh api -X PUT repos/<owner>/<repo>/environments/<name>`) and run `pnpm env:apply <environment> --only github`.
4. For a Convex app with a shared dev deployment, add the dev push:
   - In the Convex dashboard, open the dev deployment the app shares (`ENV_CONFIG.convex.deployments.dev`, the one `.env.local` names), then Settings, then Generate Development Deploy Key (or `npx convex deployment token create <name> --deployment <dev deployment>`). Store it in Infisical `dev` as `convex-deploy-key`.
   - In the manifest, set `ENV_CONFIG.convex.deployments.dev`, add `dev` to `ENVIRONMENTS` when missing, and add `dev` to the `convex-deploy-key` entry's `workflow` environments, for example `environments: ["dev", "preview", "production"]`.
   - Create the Environment with `main` as its only deployment branch, then run `pnpm env:plan dev` and `pnpm env:apply dev --only github`.
   - Copy the [template](deployments/templates/convex-dev.yml) to `.github/workflows/convex-dev.yml`, adapt its paths, and add any build step the backend needs before `convex deploy`, such as `pnpm build:packages`. Retire the manual post-merge dev push from the app's runbook once the first run is green; keep it only as the fallback for a failed run.
5. Once a pull request has a successful status check named `check`, create the ruleset from the [template](deployments/templates/main-ruleset.json): `gh api -X POST repos/<owner>/<repo>/rulesets --input docs/standards/deployments/templates/main-ruleset.json`. It requires the CI job `check` from GitHub Actions (`integration_id` 15368); created earlier, it blocks every pull request, including the one that adds the job. Rulesets need a public repository or a paid plan; a private repository on GitHub Free records the missing ruleset as an exception.

## Verify

- `gh api repos/<owner>/<repo>/rules/branches/main` lists `pull_request` and `required_status_checks` with context `check`.
- `pnpm env:plan <environment>` lists every GitHub destination with no errors.
- A staging build's `jq -r .name dist/server/wrangler.json` prints the staging Worker name.
- A manual run from a branch fails at the ref guard; one with no Environment deploy key fails at the environment check.
- A `Convex dev` run from `workflow_dispatch` on `main` is green, and its summary (`convex function-spec` on the dev deployment) includes the newest function on `main`. A dispatch from another branch fails at the ref guard; with no `dev:` key in the Environment, it fails at the key check.
- After the first merge, the Convex dashboard shows the new functions and the Worker serves the new build.
- The smoke step prints an HTTP success for `SMOKE_URL`, or for the workers.dev URL when that variable is empty.

## Migration

From 1.4: a Convex app with a shared dev deployment adds the dev push (Implementation step 4; owner decision, 2 Dec 2026, APP-1123). Until it does, the merging agent pushes `main` to dev by hand after each backend merge.

From 1.3: chain production after staging and keep `workflow_dispatch` only as a manual redeploy of `main` (owner decision, 17 Nov 2026; see [releases](releases.md)).

From 1.2: copy the smoke-check step into each deploy workflow that lacks one, and set `SMOKE_URL` on Environments with a custom domain. Environments carry no required reviewers (owner decision, 16 Nov 2026); approvals happen upstream on a decision card.
