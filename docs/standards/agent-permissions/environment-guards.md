---
type: standard
kind: capability
description: Read when installing or updating environment and local Convex hooks or retiring the template startup hook.
version: 1.0.0
applies_to: [web, mobile, backend]
---

# Environment guards

## Migration from 4.3

- A normal sync keeps existing settings. For an app with [environments](../environments.md) and [local Convex](../convex.md), run `node scripts/agent-settings.mjs --environment-guards --check` and review the plan.
- Run again without `--check` to install both Bash guards, add the [guarded anonymous Convex commands](../convex/local-backend.md) and environment commands through preview and drop the bare seed and Convex push permissions. Review any remaining project allowances separately. Include the flag in later checks and syncs for these guards.
- To remove the template's install-on-start hook, add `--retire-template` to both commands. The installer refuses a customized file or registration.

## Verify

Review the settings and hook diff in the app PR. Run the check again and confirm that it lists no changes.
