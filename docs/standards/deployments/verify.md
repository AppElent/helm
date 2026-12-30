---
type: standard
kind: capability
version: 1.7.0
applies_to: [web, backend]
description: Read when checking a deploy workflow, the shared dev push, the dev Worker or the `main` ruleset after setting them up or changing them.
---

# Deployment checks

Checks for [deployments](../deployments.md) after [setup](setup.md).

## Verify

- `node scripts/check-ruleset.mjs` (admin) passes: no classic protection, a `main` ruleset per [template](templates/main-ruleset.json) plus `weakened-checks` with its workflow.
- `gh api repos/<owner>/<repo>/environments/<name>/deployment-branch-policies` lists only `main` for `production` and `dev`.
- `pnpm env:plan <environment>` lists every GitHub destination without errors.
- A staging build's `jq -r .name dist/server/wrangler.json` prints the staging Worker name.
- A manual run from another branch, even `Main`, stops at the branch rule or `Guard ref`; one without the Environment deploy key fails at `Check environment`.
- Re-running an older run whose commit already has the guard, after a newer shipping commit has its own run, fails at `Guard stale re-run`, naming both commits; with nonempty push history the newest passes, even after docs-only commits.
- A chained mobile job: re-running only it in an older Deploy run, after a newer shipping commit has its own Deploy run, fails at `Guard stale re-run` before publishing; re-running it in the newest Deploy run passes.
- A manual Mobile Update on `main`: its first attempt passes the guard without push runs of its own; a re-run passes while its commit is `main`'s head and fails once `main` moved on.
- Checkout, setup actions and `pnpm install` print no secret in logged env.
- After the first merge, the Convex dashboard shows the new functions and the Worker serves the new build.
- The smoke step prints an HTTP success; with migrations, the run summary has a Migrations table, and a failed migration fails the run before `Deploy Worker`.
- Re-running an older `Convex dev` run whose commit already has the guard fails at its `Guard stale re-run` once `main` moved, even by a docs-only commit.
- A `Convex dev` dispatch on `main` is green and its `Function spec` summary includes the newest function; without a `dev:` key for the shared deployment it fails at `Check dev key`.
- A `CLOUDFLARE_ENV=dev` build's Worker name is `<name>-dev`. A `Worker dev` run on `main` is green, its summary shows `main`'s head at start (`Pick commit`), and `https://<name>-dev.appelent.workers.dev/` answers 200; a `pk_live_` key or another `VITE_CONVEX_URL` fails it at `Check dev services`, before the build.

## Re-run guard check

`node scripts/check-project.mjs` (CI runs it with `--strict`) finds every job in a `deploy*.yml` workflow that runs `wrangler deploy`, and every `Guard stale re-run` that follows `deploy-chained.yml`. It runs each guard's own script against the scenarios in `scripts/lib/project/deploy-guards.mjs`, with the job's env, a fake `gh` and only `bash` and `jq` on PATH. Each guard lists its real callers' runs (`on:`, `uses: ./.github/workflows/…`). Guards are repository code: run `--path` only on a trusted checkout. Commands like `wrangler` fail instead of running:

- Re-run #10 of the current commit, also with a newer run of it: passes.
- A newer commit with its own push run, no push runs, or a failed listing: fails with a `::error::` naming the reason; the last two also name the workflow file. Listing another workflow fails.
- A chained guard's manual run, without push runs: passes at `main`'s head, fails once `main` moved or its head cannot be read. Its `DEPLOY_WORKFLOW` must name its caller.

It also warns when the guard is missing, lacks `if: github.run_attempt != '1'`, sets `continue-on-error`, follows a deploy step, uses `run: >`, or sits in unreadable (non-block) steps. Convex dev's guard and pre-`deploy-chained.yml` mobile guards are left alone. `Guard ref` must pass `main` and fail `Main` with `::error::`. It warns on an `if:` ref guard, a concurrency group testing `github.ref` without `github.ref_protected`, and a deploy job (or caller) gated only by its `if:`. Tests: `tests/deploy-guards.test.mjs` (developer-home).
