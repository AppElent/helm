---
version: 4.12.0
description: Coding rules and task-specific implementation references.
---

# Coding standards

<!-- appelent-standards:start -->
## Shared guidance

Read only what the task needs; never preload every standard.

1. **Every code change:** [general coding](docs/standards/general-coding.md), plus [mobile coding](docs/standards/mobile-coding.md) for native code.
2. **When the task matches a row:** the linked standard.

| Task | Read |
| --- | --- |
| Adding, moving, or naming native files | [Mobile structure](docs/standards/mobile-structure.md) |
| Deciding which platforms a feature ships on, adding or moving a web or mobile route, or shareable links | [Platform parity](docs/standards/platform-parity.md) |
| Making a shared, join, or invite link open the app; associated domains for password-manager autofill | [App links](docs/standards/app-links.md) |
| Repository, package manager, formatter, types, tests, CI, or toolkit sync | [Baseline](docs/standards/baseline.md) |
| Top-level folders, workspace packages, or shared code between web, Convex, and mobile | [Repository layout](docs/standards/repo-layout.md) |
| Dependabot or automated dependency PRs | [Dependency updates](docs/standards/dependency-updates.md) |
| Web app stack, UI states, or browser capabilities | [Web baseline](docs/standards/web-baseline.md) |
| Expo setup or native configuration | [Mobile baseline](docs/standards/mobile-baseline.md) |
| Native builds, getting one onto a phone, TestFlight, OTA updates, or releases | [Mobile distribution](docs/standards/mobile-distribution.md) |
| Running, driving or screenshotting the mobile app on an iOS simulator | [Mobile run](docs/standards/mobile-run.md) |
| Reporting work as done, verified, or accepted | [Verification](docs/standards/verification.md), then the project's check commands |
| Environment variables, secrets, `env.manifest.ts`, or `env:*` scripts | [Environments](docs/standards/environments.md) |
| Claude Code settings, hooks, allow or deny rules, or a command the deny list blocked | [Agent permissions](docs/standards/agent-permissions.md) |
| Creating, preparing, or cleaning a worktree | [Workspaces](docs/standards/workspaces.md) |
| Authentication | [Auth](docs/standards/auth.md) |
| Convex functions, schema, migrations, seeds, tests, or account deletion and export | [Convex backend](docs/standards/convex.md) |
| The central account portal: `convex/accountPortal.ts` or the portal that calls it | [Account portal](docs/standards/account-portal.md) |
| Convex query reads, subscription retention, or local read caches | [Convex query caching](docs/standards/convex-query-caching.md) |
| Localization | [i18n](docs/standards/i18n.md) |
| Error reporting and source maps | [Sentry monitoring](docs/standards/sentry-monitoring.md) |
| In-app problem reports | [Issue reporting](docs/standards/issue-reporting.md) |
| Pull-request previews | [Previews](docs/standards/previews.md) |
| Staging or production deploys, deploy workflows, or branch rules | [Deployments](docs/standards/deployments.md) |
| When a change ships where, release cadence, versioning, tags, or rollback | [Releases](docs/standards/releases.md) |
| Web manifest, installability, or service worker | [PWA](docs/standards/pwa.md) |
| Application CLI or browser login for it | [App CLI](docs/standards/app-cli.md) |
| MCP server or tools | [MCP](docs/standards/mcp.md) |
| Documentation or instruction changes | [Documentation](docs/standards/documentation.md) |
| Loading an external skill (Expo, Vercel React Native, better-*) | [Specialist skills](docs/standards/specialist-skills.md) |

### Working with standards

- **Conform:** follow standards as written. Rules are required unless marked **Default**. Installed copies are never edited in the project.
- **Improve:** when a standard is wrong, unclear, or missing a rule other projects would share, propose the change upstream with the `developer-tools` skill: a pull request when concrete, an issue when not.
- **Differ:** when this project needs something else, discuss it with the user first; never deviate silently. Record the agreed exception below: rule, scope, replacement, reason.

Project decisions below select implementations and explain deviations from shared defaults.
<!-- appelent-standards:end -->

## Helm decisions

- **Layout:** the [repository layout](docs/standards/repo-layout.md) standard: the web app is the repository root (TanStack Start on a Cloudflare Worker), `convex/` beside it, the Expo app in `apps/mobile` (iOS only for now), shared code in `packages/core` (`@helm/core`).
- **Access:** multi-user from day one. Every public Convex function resolves its caller through `convex/lib/auth.ts` and scopes data to that owner. Sign-up is invite-only: the Clerk user ids in the Convex env var `HELM_ALLOWED_USER_IDS` may use Helm; `requireAllowedUserId` refuses everyone else with `notAllowed`.
- **Localization:** Dutch (fallback) and English. One catalog, [packages/core/src/messages.ts](packages/core/src/messages.ts); the saved choice is `profiles.locale`, first set from the browser or device language.
- **Naming:** tables and modules are named for Helm concepts, never for one provider (no `linear*` tables); providers are kinds of a connection (data model v2.1 on APP-1045).
- **Sign-in on iOS:** email code only in the scaffold. Apple and Microsoft sign-in need the Apple App ID and Clerk redirect URLs first (APP-1047 Restpunten).
- **Staging on Convex dev (exception, APP-1064):** rule: [Environments](docs/standards/environments.md) has staging read Infisical `prod` and run as a frontend on production Convex. Scope: v1, until production goes live. Replacement: staging (`helm-staging` on helm-stg.appelent.nl) reads Infisical `dev`, so it signs in on the Clerk development instance and talks to the dev deployment `patient-shrimp-973`; its functions deploy with `convex-deploy-key` from Infisical `dev`, a `dev:` key. Reason: Head of Engineering decision for speed; production needs Eric's yes. `env:check` warns `source.nonstandard` for staging until this is undone.
