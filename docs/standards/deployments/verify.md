---
type: standard
kind: capability
version: 1.4.0
applies_to: [web, backend]
description: Read when checking a deploy workflow, the shared dev push, the dev Worker or the `main` ruleset after setting them up or changing them.
---

# Deployment checks

Checks for [deployments](../deployments.md) after [setup](setup.md).

## Verify

- `gh api repos/<owner>/<repo>/rules/branches/main` lists `pull_request` and `required_status_checks` with `check`; `.../environments/<name>/deployment-branch-policies` lists only `main` for `production` and `dev`.
- `pnpm env:plan <environment>` lists every GitHub destination without errors.
- A staging build's `jq -r .name dist/server/wrangler.json` prints the staging Worker name.
- A manual run from a branch stops at the branch rule or `Guard ref`; one without the Environment deploy key fails at `Check environment`.
- Re-running an older run whose commit already has the guard, after a newer shipping commit has its own run, fails at `Guard stale re-run`, naming both commits; with nonempty push history the newest passes, even after docs-only commits.
- A chained mobile job: re-running only it in an older Deploy run, after a newer shipping commit has its own Deploy run, fails at `Guard stale re-run` before publishing; re-running it in the newest Deploy run passes.
- A manual Mobile Update on `main`: its first attempt passes the guard without push runs of its own; a re-run passes while its commit is `main`'s head and fails once `main` moved on.
- Checkout, setup actions and `pnpm install` print no secret in their logged env.
- After the first merge, the Convex dashboard shows the new functions and the Worker serves the new build.
- The smoke step prints an HTTP success; with migrations, the run summary has a Migrations table, and a failed migration fails the run before `Deploy Worker`.
- Re-running an older `Convex dev` run whose commit already has the guard fails at its `Guard stale re-run` once `main` moved, even by a docs-only commit.
- A `Convex dev` dispatch on `main` is green and its `Function spec` summary includes the newest function; without a `dev:` key for the shared deployment it fails at `Check dev key`.
- A `CLOUDFLARE_ENV=dev` build's `jq -r .name dist/server/wrangler.json` prints `<name>-dev`. A `Worker dev` run on `main` is green, its summary shows `/version` with `main`'s head when the run started (`Pick commit`), and `https://<name>-dev.appelent.workers.dev/` answers 200; a `pk_live_` key or another `VITE_CONVEX_URL` fails it at `Check dev services`, before the build.

## Re-run guard check

`node scripts/check-project.mjs` (CI runs it with `--strict`) finds every job in a `deploy*.yml` workflow that runs `wrangler deploy`, and every `Guard stale re-run` that follows `deploy-chained.yml`. It runs each guard's own script against the scenarios in `scripts/lib/project/deploy-guards.mjs`, with the job's env, a fake `gh`, and a PATH of only `bash` and `jq`. Each guard lists the runs of its real callers, from `on:` and `uses: ./.github/workflows/…`. A guard is the repository's own code, as CI runs it: run `--path` only on a trusted checkout. A command called by name, such as `wrangler`, fails instead of running:

- Re-run #10 of the current commit, and with a newer run of the same commit: passes.
- A newer commit with its own push run, no push runs, or a failed listing: fails with a `::error::` naming the reason; the last two also name the workflow file. A listing of another workflow fails.
- A chained guard's manual run, without push runs: passes at `main`'s head, fails once `main` moved or its head cannot be read. Its `DEPLOY_WORKFLOW` must name its caller.

It also warns when the guard is missing, lacks `if: github.run_attempt != '1'`, sets `continue-on-error`, follows a deploy step, uses `run: >`, or sits in steps it cannot read (block YAML only). Convex dev's guard and mobile guards older than `deploy-chained.yml` are left alone. Its tests live in developer-home's `tests/deploy-guards.test.mjs`.
