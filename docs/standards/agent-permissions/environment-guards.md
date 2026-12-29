---
type: standard
kind: capability
description: Read when installing or updating environment and local Convex hooks or retiring the template startup hook.
version: 1.2.0
applies_to: [web, mobile, backend]
---

# Environment guards

## Migration from 4.3

- A normal sync keeps existing settings. For an app with [environments](../environments.md) and [local Convex](../convex.md), run `node scripts/agent-settings.mjs --environment-guards --check` and review the plan.
- Run again without `--check` to install both Bash guards, add the [guarded anonymous Convex commands](../convex/local-backend.md) and environment commands through preview and drop the bare seed and Convex push permissions. Review any remaining project allowances separately.
- Later runs without the flag refresh every installed or registered guard from its standard and add no registrations or environment permissions. `check-project --strict` warns by filename when a copy drifts or a registered guard is missing.
- To remove the template's install-on-start hook, add `--retire-template` to both commands. The installer refuses a customized file or registration.

## Unprefixed Convex rules (APP-2010)

- The local Convex guard checks only commands that start with `CONVEX_AGENT_MODE=anonymous`, so an allow rule without it, such as `Bash(pnpm exec convex dev --once)` or `Bash(npx convex env set:*)`, auto-approves a push or variable change on the selected cloud deployment.
- Every run of `node scripts/agent-settings.mjs`, with or without `--environment-guards`, removes such rules (`--check` only lists them), and `check-project` fails while one remains. In a project that registers `convex-local-guard.mjs`, a removed rule for one of the ten guarded commands is replaced by its prefixed form; a plain run grants nothing else.
- From 1.1: after the sync, run it and commit the removal in a pull request that says why.

## Verify

Review the settings and hook diff in the app PR. Run the check again and confirm that it lists no changes.
