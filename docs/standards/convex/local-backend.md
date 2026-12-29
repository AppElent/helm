---
type: standard
kind: capability
description: Set up and run an agent's local Convex backend, its guard hook and allow rules, the generated API check, and per-user demo seeding.
version: 1.1.0
applies_to: [backend]
---

# Convex local backend

Supporting detail for [local agent deployments](../convex.md#local-agent-deployments).

## Implementation

1. Start it with `CONVEX_AGENT_MODE=anonymous npx convex dev` (or `pnpm exec convex`) as a background command with the longest limit the client allows (Claude Code: `run_in_background` with `timeout: 7200000`); the default limit stops it mid-check. Every Convex command against it carries the same prefix, `env set`/`get`/`list` included.
2. A new backend's first push fails until the app's required variables are set: set them with `env set` once `dev` prints its address, then wait for `Convex functions ready!` before seeding or calling functions.
3. `codegen` needs a deployment: in a new worktree, regenerate with `dev --once`.
4. `convex.json` sets `"aiFiles": { "enabled": false }`; otherwise Convex 1.51 and later rewrites its block in `AGENTS.md` on every `dev`. `check-project` warns when it is missing.
5. Each app's `.claude/settings.json` allows exactly these prefixed commands, for both `npx convex` and `pnpm exec convex`: `dev`, `dev:*`, `env set:*`, `env get:*`, `env list`. `agent-settings.mjs` removes Convex allow rules without the prefix; `check-project` fails on them.
6. Copy [`convex-local-guard.mjs`](convex-local-guard.mjs) to `.claude/hooks/` and register it as a `PreToolUse` hook, `node "$CLAUDE_PROJECT_DIR/.claude/hooks/convex-local-guard.mjs"` with matcher `Bash`, so it still runs after a `cd`. It checks only commands that run the prefix (a command that only names it, such as `grep CONVEX_AGENT_MODE=anonymous …`, keeps the normal flow); it allows only `dev` with local-only flags (`--once`, `--until-success`, `--verbose`, `--tail-logs`, `--typecheck=…`, `--codegen=…`) and `env list|get NAME|set NAME VALUE`, alone or inside one leading `cd <path> &&` (or `;`), the path starting with `/`, `./` or `../`, and a trailing `2>&1` with one `| tail` or `| head` (`allowedShape`). After `;` it checks both the `cd` folder and the current one, where the command runs if the `cd` fails. It never asks, because nobody answers a prompt in an unattended thread; a refused command is run by Eric or rerun in an allowed shape. It also denies when `CONVEX_DEPLOYMENT` (shell, `.env.local` or `.env`) is not `anonymous:` or `local:`, or a deploy credential (`CONVEX_DEPLOY_KEY`, `CONVEX_DEPLOYMENT_TOKEN`, `CONVEX_SELF_HOSTED_URL`, `CONVEX_SELF_HOSTED_ADMIN_KEY`, `CONVEX_OVERRIDE_ACCESS_TOKEN`) appears there, since it wins over the selector.
7. Add `node docs/standards/convex/check-convex-api.mjs` to `pnpm check`. It needs no backend, reads the default `api.d.ts` format (no `codegen.staticApi`), and misses output that differs between Convex CLI versions; an app that must catch that adds a CI step that regenerates against a throwaway local backend and fails on a diff.

## Shared dev deployment

- Worktrees share the dev deployment unless prepared with their own backend ([workspaces](../workspaces.md)). A schema push there changes every worktree's backend, so push only schema every open branch can run against; a schema change that breaks other branches gets its own backend.
- CI pushes `main` to shared dev on every merge that changes the backend ([deployments](../deployments.md)). A manual push of `main` is only the fallback for a failed or missing run. A failed run can mean a branch left data that `main`'s schema rejects; fix that data or that branch, not `main`.

## Preview and per-user demo data

A preview deployment runs one internal seed entry point, `--preview-run seedPreview:seedPreview`, that loads catalogs only. Per-user demo data needs an identity and is seeded on request.

`convex run --identity` only runs public functions. On a dev or worktree deployment, never production, push a throwaway public wrapper that calls the internal seed (`ctx.runAction(internal.seed.seedDummyData, {})`), run it with `convex run <file>:<name> --identity '{"subject":"user_…"}'`, then delete it and push again.

## Verify

- `CONVEX_AGENT_MODE=anonymous npx convex dev --once` runs without a prompt; `npx convex deploy` and a prefixed command with a deploy key in `.env.local` are refused.
- Adding a module without regenerating `convex/_generated` makes `pnpm check` fail.
