<!-- appelent-guidelines:start -->
Before implementing or reviewing code, read CODING_STANDARDS.md.
For UI work, also read DESIGN_SYSTEM.md. Follow their task-specific links.
<!-- appelent-guidelines:end -->

# Helm

Helm shows one person only what is waiting for them: decisions and hand-offs from agents, across apps. It has four parts, and uses pnpm, always:

- Web: TanStack Start on a Cloudflare Worker, at the repository root.
- Backend: Convex, in `convex/`.
- iOS-only Expo app: `apps/mobile`.
- Shared code: `packages/core` (`@helm/core`).

| When you are… | Read |
| --- | --- |
| Building a screen or flow | [designs/helm_final.md](designs/helm_final.md), then [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md#helm) |
| Adding a Convex table or function, or touching access | [Helm decisions](CODING_STANDARDS.md#helm-decisions): every public function resolves its caller through `convex/lib/auth.ts` |
| Writing user-visible text, in either app | [packages/core/src/messages.ts](packages/core/src/messages.ts): every string needs both Dutch and English |
| Adding or changing an environment variable | [env.manifest.ts](env.manifest.ts) and [Environments](docs/standards/environments.md) |
| Running checks | `pnpm verify` (CI runs it, then `pnpm build`) |
| Running the phone app | [Mobile run](docs/standards/mobile-run.md) |
| Checking a change live on dev, signed in and with real Linear data | [Live checks](docs/runbooks/live-checks.md): use the test identity, not Eric's account |
| Merging a change to `convex/`, `packages/core` or the lockfile | Check that the [Convex dev](.github/workflows/convex-dev.yml) run for the merge is green |

CI keeps the shared dev deployment (`patient-shrimp-973`) on `main`: after every merge that changes the backend, the Convex dev workflow pushes `main`'s functions there. A manual push of `main` to shared dev is only the fallback when that run failed; rerun the workflow on `main` first.

A worktree without a Convex project runs on a local anonymous backend:

1. Run `CONVEX_AGENT_MODE=anonymous npx convex dev`.
2. Set `CLERK_JWT_ISSUER_DOMAIN` and `HELM_ALLOWED_USER_IDS` with `npx convex env set`.

## Factory workflow

The [factory runbook](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md) (on the Mac: `~/Developer/developer-home/RUNBOOK.md`) owns this process; where this section differs, the runbook wins.

Linear is the source of truth: workspace `appelent`, team AppElent, key `APP`, label `app:helm`. Every issue has the app label and a blast radius. Track work in Linear, never as GitHub Issues.

Work in a worktree from `origin/main`, on a branch named `<type>/app-123-short-slug`. The PR description needs:

- `Fixes APP-123`.
- A `Risk: low|med|high` line with one line on why.
- The matching `blast-radius:*` label on the PR.

When in doubt, pick the higher tier:

- low: copy, styling, small fixes, tests, refactors within one module, docs.
- med: new features, UI flows, new dependencies, shared behaviour across several screens.
- high: Convex schema, data migrations, deleting data, auth, permissions, production config, secrets, CI or deploy config, large dependency upgrades, and anything that can break the installed app or affect other users without a way back.

Review by the runbook's [Review by risk tier](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md#review-by-risk-tier). UI changes carry screenshots, and new screens wait for Eric's approval before merge.

A coding agent merges only its own PR: on a `full send` brief's green path, or after Eric answered "Mergen". Never read or change production secrets, and never approve production deployments.
