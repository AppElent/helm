---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, backend]
description: Read when checking a deploy workflow, the shared dev push or the `main` ruleset after setting them up or changing them.
---

# Deployment checks

Checks for [deployments](../deployments.md) after [setup](setup.md).

## Verify

- `gh api repos/<owner>/<repo>/rules/branches/main` lists `pull_request` and `required_status_checks` with `check`; `.../environments/<name>/deployment-branch-policies` lists only `main` for `production` and `dev`.
- `pnpm env:plan <environment>` lists every GitHub destination without errors.
- A staging build's `jq -r .name dist/server/wrangler.json` prints the staging Worker name.
- A manual run from a branch stops at the branch rule or `Guard ref`; one without the Environment deploy key fails at `Check environment`.
- Re-running an older run whose commit already has the guard, after a newer shipping commit has its own run, fails at `Guard stale re-run`, naming both commits; re-running the newest passes, also after docs-only commits.
- Checkout, setup actions and `pnpm install` print no secret in their logged env.
- After the first merge, the Convex dashboard shows the new functions and the Worker serves the new build.
- The smoke step prints an HTTP success; with migrations, the run summary has a Migrations table, and a failed migration fails the run before `Deploy Worker`.
- Re-running an older `Convex dev` run whose commit already has the guard fails at its `Guard stale re-run` once `main` moved, even by a docs-only commit.
- A `Convex dev` dispatch on `main` is green and its `Function spec` summary includes the newest function; without a `dev:` key for the shared deployment it fails at `Check dev key`.
