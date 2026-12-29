---
type: standard
kind: capability
version: 1.3.0
applies_to: [web, backend]
description: One-time setup of the deploy workflow, GitHub Environments, the shared Convex dev push, the dev Worker and the main ruleset for an app.
---

# Deployment setup

One-time steps for [deployments](../deployments.md).

## Deploy workflow

1. Copy [deploy.yml](templates/deploy.yml) and [deploy-web.yml](templates/deploy-web.yml) into `.github/workflows/` and adapt them. Add `workflow_call:` to the CI workflow and drop its `push: main` trigger. Without staging, the production job needs `checks` and a push deploys production. Set `SMOKE_URL` on each Environment that serves a custom domain; until a workflow has `Smoke check`, the shipper runs the same curl. Only non-shipping design studies, documentation and root Markdown go in `paths-ignore`.
2. With a mobile app, copy [deploy-chained.yml](templates/deploy-chained.yml) as `mobile-update.yml`, put its publish steps after `Guard stale re-run`, and uncomment the `mobile` job in `deploy.yml`. Keep `actions: read` on that caller job and on every job that publishes; set `DEPLOY_WORKFLOW` if Deploy has another file name.
3. In the manifest, land build values on `vite-build` and deploy credentials on `workflow` for each deployed environment. Mark `VITE_CONVEX_URL` `suppliedIn` those environments by `convex deploy --cmd-url-env-var-name CONVEX_URL`.
4. Create a production deploy key in the Convex dashboard and store it in Infisical. For each backend running `Run migrations` (production, separate staging and shared dev), check the key’s `allowedActions` via [List deploy keys](https://docs.convex.dev/management-api/list-deploy-keys). The minimum is `deployment:deploy` for `convex deploy`, `deployment:functions:runInternalQueries` for `migrations:status` and `deployment:functions:runInternalMutations` for `migrations:runAll`. A deploy-only key can push functions and then fail before the Worker deploy.

   Create the Environment with `main` as its only deployment branch, then run `pnpm env:apply <environment> --only github`. An Environment created without these two calls lets every branch deploy:

   ```sh
   gh api -X PUT repos/<owner>/<repo>/environments/<name> -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
   gh api -X POST repos/<owner>/<repo>/environments/<name>/deployment-branch-policies -f name=main
   ```

## Shared dev push

1. Open the shared dev deployment (`ENV_CONFIG.convex.deployments.dev`, the one `.env.local` names), then Settings, Generate Development Deploy Key (or `npx convex deployment token create <name> --deployment <dev deployment>`). Store it as `convex-deploy-key` in Infisical `dev`, in the app's own folder, never `/`, which routes one app's key into every app's Environment.
2. In the manifest, set `ENV_CONFIG.convex.deployments.dev`, add `dev` to `ENVIRONMENTS`, and to the `convex-deploy-key` entry's `workflow` environments.
3. Before the workflow lands on `main`, create the `dev` Environment with the two calls above, then run `pnpm env:plan dev` and `pnpm env:apply dev --only github`. Its merge starts a run at once, and a run finding no `dev` Environment creates one without the branch rule.
4. Copy [convex-dev.yml](templates/convex-dev.yml) to `.github/workflows/`, adapt its paths, replace `<deployment>` in `Check dev key`, and add any build the backend needs before `convex deploy`, such as `pnpm build:packages`. Once a run is green, a manual post-merge dev push is only the fallback for a failed run.
5. Drop `Run migrations` from both workflows while the app has no `convex/migrations.ts`; with one, keep it in both. The dev job's `timeout-minutes` is 45 with the step and 15 without, since a hung run blocks later pushes.

## Dev Worker

1. In `wrangler.jsonc`, add `env.dev`: `"name": "<name>-dev"`, `"workers_dev": true`, `"routes": []` and its own copy of every binding.
2. In the manifest, add `dev` to the `vite-build` environments of `VITE_CONVEX_URL`, `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_SENTRY_DSN`, and to the `workflow` environments of `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Then run `pnpm env:apply dev --only github`.
3. Copy and adapt [worker-dev.yml](templates/worker-dev.yml). Each run publishes `main`'s head, so it needs no `Guard stale re-run`; `/version` on `https://<name>-dev.appelent.workers.dev` must report it.

## Ruleset

Only after a pull request has a green `check` (earlier, the ruleset blocks every pull request, even the one adding the job):

```sh
gh api -X POST repos/<owner>/<repo>/rulesets --input docs/standards/deployments/templates/main-ruleset.json
```

It requires `check` from GitHub Actions (`integration_id` 15368). Rulesets need a public repository or paid plan; a private GitHub Free repository records the missing ruleset as an exception.

Then run the [checks](verify.md).
