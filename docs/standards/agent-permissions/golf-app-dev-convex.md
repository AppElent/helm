---
type: standard
kind: capability
version: 1.0.0
applies_to: [backend]
description: Read before pushing Convex functions to golf-app's dev deployment.
---

# Golf-app dev Convex push

Project binding for [agent permissions](../agent-permissions.md): agents may push Convex functions to golf-app's **dev** deployment only, with `convex dev --once` and **no deploy key**. That path cannot reach production. Production Convex (`convex deploy`, `--prod`, a `prod:` deployment or a deploy key) stays on the deny list and in `hard_deny`.

## Rules

- After a backend merge, golf-app's **Convex dev** workflow (`.github/workflows/convex-dev.yml`) pushes `main` to dev; check that run. Push by hand only as the fallback, when that run failed or dev must catch up with `main`.
- Push from an up-to-date checkout or worktree of golf-app `main`, with `CONVEX_DEPLOY_KEY` unset and `CONVEX_DEPLOYMENT` set to the configured `dev:` deployment, never a `prod:` value:

  `env -u CONVEX_DEPLOY_KEY CONVEX_DEPLOYMENT=dev:<golf-app-dev> pnpm exec convex dev --once`

- Never print secrets, deploy keys or the contents of `~/.convex`.
- This covers golf-app's dev deployment only. Never add a hook exception, an allow rule that shadows `BASELINE_DENY`, or a deploy-key path for it.

## Verify

- A read-only `convex function-spec` on the same `dev:` deployment, without a deploy key, shows the pushed functions.
- In a golf-app session, the push above is allowed; a deploy key or a production deployment flag is refused. The hook does not read a `CONVEX_DEPLOYMENT=prod:` assignment, so the rule above, not the hook, keeps that out.
