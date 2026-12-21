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
| Making a store release, or publishing, fixing or rolling back a production app update | [Mobile releases](docs/runbooks/mobile-releases.md) |
| Checking a change live on dev, signed in and with real Linear data | [Live checks](docs/runbooks/live-checks.md): use the test identity, not Eric's account |
| Merging a change to `convex/`, `packages/core` or the lockfile | Check that the [Convex dev](.github/workflows/convex-dev.yml) run for the merge is green |

CI keeps the shared dev deployment (`patient-shrimp-973`) on `main`: after every merge that changes the backend, the Convex dev workflow pushes `main`'s functions there. A manual push of `main` to shared dev is only the fallback when that run failed; rerun the workflow on `main` first.

Deploy re-runs refuse to roll staging or production back once `main` has a newer Deploy run. Never re-run a Deploy run from before that guard (APP-1853): it deploys its older commit. To roll back, revert on `main`.

A worktree without a Convex project runs on a local anonymous backend:

1. Run `CONVEX_AGENT_MODE=anonymous npx convex dev`.
2. Set `CLERK_JWT_ISSUER_DOMAIN` and `HELM_ALLOWED_USER_IDS` with `npx convex env set`.

## Factory workflow

Follow the [factory runbook](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md) at `~/Developer/developer-home/RUNBOOK.md` for ownership, delivery, review and approvals.

Linear team `APP`, `app:helm`. Use `<type>/app-123-short-slug`. Link the issue in the PR, explain the risk and match the `blast-radius:*` label. Attach UI evidence when relevant. Never read production secrets, run direct production deploys from the Mac, or approve manual production releases. Bounded, reviewed PR merges to `main` through CI follow `RUNBOOK.md`.
