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
| Reviewing a change or pull request, or briefing a reviewer | [Review](docs/standards/review.md) |
| Environment variables, secrets, `env.manifest.ts`, or `env:*` scripts | [Environments](docs/standards/environments.md) |
| Claude Code settings, hooks, allow or deny rules, or a command the deny list blocked | [Agent permissions](docs/standards/agent-permissions.md) |
| Creating, preparing, or cleaning a worktree | [Workspaces](docs/standards/workspaces.md) |
| Authentication | [Auth](docs/standards/auth.md) |
| Convex functions, schema, migrations, seeds, tests, or account deletion and export | [Convex backend](docs/standards/convex.md) |
| In-app test data, its Settings section, or `TEST_DATA_EMAILS` | [Test data](docs/standards/test-data.md) |
| The central account portal: `convex/accountPortal.ts` or the portal that calls it | [Account portal](docs/standards/account-portal.md) |
| Convex query reads, subscription retention, or local read caches | [Convex query caching](docs/standards/convex-query-caching.md) |
| Writes made without signal, a write queue, or a durable outbox | [Offline writes](docs/standards/convex-query-caching/offline-writes.md) |
| Localization | [i18n](docs/standards/i18n.md) |
| Error reporting and source maps | [Sentry monitoring](docs/standards/sentry-monitoring.md) |
| In-app problem reports | [Issue reporting](docs/standards/issue-reporting.md) |
| Pull-request previews | [Previews](docs/standards/previews.md) |
| Staging or production deploys, the shared dev backend's push from `main`, deploy workflows, or branch rules | [Deployments](docs/standards/deployments.md) |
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
- **Access:** multi-user from day one. Every public Convex function resolves its caller through `convex/lib/auth.ts` and scopes data to that owner. Every signed-in AppElent account has its own Helm (APP-1946): one user per account, no invite list and no teams, so owner scoping is the only thing that keeps accounts apart (`convex/isolation.test.ts`). Per-account limits (`USER_LIMITS` in `packages/core/src/model.ts`, `SOURCE_MAX_ENABLED` in `packages/core/src/sources.ts`, enforced in `convex/lib/limits.ts`) keep one account from filling the shared deployment or spending its compute (APP-1961). A limit check reads small rows, never whole items: the `openPosts` markers and the `usage` row. Every mutation that opens a posted item calls `admitPost` (new posts) and `openedPost`, and every one that closes an item calls `closedPost`. Sync runs start through `requestSync`, at most one per minute per account.
- **Account data (APP-1953):** Instellingen, Account, on web and iOS, exports and deletes Helm's data only; the shared AppElent account (Clerk) stays, so Helm deletes no Clerk user and revokes no Apple grant (the account portal, APP-483, deletes the whole account). `convex/lib/accountData.ts` gives every table its treatment, so a new table fails typecheck until it is placed. Deletion is the `account.deleteData` action: it checks `expectedSubject` and a sign-in in the last five minutes from a fresh session token (`lib/recentSignIn.ts`), then runs bounded batches; the client repeats until `done`, then signs out. The last batch writes an `accountDeletions` marker: while it exists every root insert calls `refuseIfDeleted` (`lib/accountDeletion.ts`) and refuses with `accountDeleted`, `profiles.viewer` reports `deleted`, and only the app's `profiles.restart` clears it. A new mutation that creates an owner's first row must call `refuseIfDeleted`. The privacy policy is `/privacy` (public) and the same catalog text on iOS. The export keeps `_id`, `_creationTime` and OAuth `clientId`s (APP-1970): ids are how one row in the file points at another (an answer at its item), the creation time is part of your history, and a `clientId` names the connected app that acted; none of them grants access. The "internal identifiers" the [Convex standard](docs/standards/convex.md) leaves out are the ones that do: auth subjects, invite codes, tokens. Before deleting, iOS confirms a sign-in older than five minutes with an emailed code (Clerk session reverification), as the web does with Clerk's modal; both say when a failure came after some rows were already deleted. A closed setup proposal keeps only the origin of each proposed callback URL; proposals closed before APP-1970 keep the full URL until the account deletes its data.
- **Test data (APP-2270):** the [test-data](docs/standards/test-data.md) standard, in Instellingen, Account, on web and iOS, for accounts on `TEST_DATA_EMAILS` (`testDataAllowed` in `convex/lib/auth.ts`; never for a connected app). Only `items` carry the marker (`isTestData`, index `by_owner_isTestData`); answers, notes, audit rows, deliveries, `openPosts` and thread starts hang off an item and are cleared with it, so no other table needs one. A test item reaches nothing outside Helm: no deliveries, withdrawals, pushes, delegation or default answers, no usage count or hands thread, and connected apps never see it (`hiddenFrom` in `convex/lib/items.ts`). Answers and notes on it are stored as already handled (`waiting: false`). A new side effect on items checks `isTestData` at its choke point.
- **Localization:** Dutch (fallback) and English. One catalog, [packages/core/src/messages.ts](packages/core/src/messages.ts); the saved choice is `profiles.locale`, first set from the browser or device language.
- **Naming:** tables and modules are named for Helm concepts, never for one provider (no `linear*` tables); providers are kinds of a connection (data model v2.1 on APP-1045).
- **MCP Tasks:** `post_item`'s task is read from the item, with the item id as the task id (APP-1171), as [MCP § Tasks](docs/standards/mcp.md#tasks) allows. Details: [the MCP runbook](docs/runbooks/mcp.md#tasks).
- **Sign-in:** email code, Sign in with Apple and Continue with Microsoft, on iOS and web (APP-1084); no Google and no passkeys (APP-1014). iOS: Apple through the system sheet (`@clerk/expo/apple`), Microsoft in an in-app browser back to `<scheme>://sso-callback`, with the install variant's scheme (`apps/mobile/src/app-scheme.ts`). Register each variant's bundle ID (team `D8AMB5N29A`) under Native applications and add its callback as a redirect URL on the corresponding Clerk instance. Use Helm (`com.appelent.helm`, `helm://sso-callback`) and Helm Preview (`com.appelent.helm.preview`, `helm-preview://sso-callback`) on the live instance, Helm Dev (`com.appelent.helm.dev`, `helm-dev://sso-callback`) on the test instance.
- **Error reporting:** one Sentry project, `appelent/helm`, for every surface, told apart by the `app` tag: `helm-web` (browser), `helm-web-server` (the Worker, `src/server.ts`), `helm-mobile` (iOS) and `helm-convex` (every failed query, mutation, action, cron and scheduled job on the production Convex deployment, with its sanitized message and `func`, forwarded from `convex logs` by Developer Home's incident inbox: see the [Sentry runbook](docs/runbooks/sentry.md), APP-2171). DSN, org, project, the app surface tags and the client redaction rules live in [packages/core/src/observability.ts](packages/core/src/observability.ts); the backend's redaction is the forwarder's, in Developer Home. Local runs (localhost URLs, `__DEV__`) and the CI check build (`VITE_SENTRY_ENVIRONMENT=ci`) never send. No names or emails: web `dataCollection` and mobile `sendDefaultPii` collect nothing personal, the user is only the Clerk id, and feedback forms have no name or email field. `SENTRY_AUTH_TOKEN` is build-only (source maps), never `VITE_*`, `EXPO_PUBLIC_*` or a tracked file; builds without it skip the upload. The MCP endpoint reports its own faults through `src/lib/mcp/report.ts` (tagged `mcp_step`), because the Worker records no console output, and answers them as a tool error or JSON-RPC error, never an HTTP 500 (APP-2159). Helm's refusals (`ConvexError`) are not reported, except a `ConvexError` thrown in a cron or scheduled job, which has no client to show it to.
- **Report a problem:** **Melden** in the web navigation (every signed-in page), the ••• menu on an iOS item, and a Settings row on both open the Sentry feedback form (APP-1834, [designs/feedback/melden_final.md](designs/feedback/melden_final.md)). Each asks **Probleem** or **Verbetering** first; shaking the iPhone reports a problem without asking, except while the Instellingen modal is open (the form cannot present over it, so the row closes the modal first). A report carries `feedback_kind`, `feedback_entry`, a route template and a validated `item_id` as tags on that feedback event only. They are set in the client's `beforeSendFeedback` hook, never on the scope (`packages/core/src/feedback.ts`).
- **Three app variants:** the iPhone app follows the mobile-distribution standard (Eric, 9 Dec 2026, APP-1383; it replaces his 1 Dec choice of one bundle ID). `apps/mobile/app.config.ts` picks the identity from `APP_VARIANT`: Helm (`production`, `com.appelent.helm`, scheme `helm`), Helm Preview (`preview`, `com.appelent.helm.preview`, `helm-preview`, ad hoc only) and Helm Dev (`development`, `com.appelent.helm.dev`, `helm-dev`). Unset means development; an unknown value stops the build. Dev and Preview have badged icons (`apps/mobile/scripts/badge-icons.mjs`). Production keeps the original icons. Each variant has its own home-screen name, widget bundle ID and app group. `eas.json` has exactly `development`, `preview-internal` and `production`; TestFlight takes the production build. Helm Preview follows the `preview` channel; merges to `main` publish OTA updates there (`mobile-update.yml`) when the runtime fingerprint matches, otherwise the job says a rebuild is due. Each channel's fingerprint is its variant's (`scripts/fingerprint.mjs`). Publish by hand only through `pnpm mobile:update:<channel>`.
- **Compatibility comment:** `.github/workflows/breaking.yml` is the [baseline](docs/standards/baseline.md#compatibility-evidence) template, unchanged. It compares every pull request with its base and keeps one comment with five checks. It is advisory: `check` stays the only required check, and a pass authorizes no merge. Forks and Dependabot get no comment. Review these yourself, the checks do not see them: argument types, return values, behavior and access; the MCP server's resources, prompts, skills and views; the body of the callbacks Helm sends; and the links other apps open (`/i/<id>`).
- **Plugin terminal lines (exception, proposed in APP-1170, agreed by merging it):** the Claude Code plugin (`plugins/claude-code`) keeps its terminal lines in its own NL/EN table (`LINES` in `hooks/core.ts`), not in the catalog. The rule is [i18n](docs/standards/i18n.md) "one catalog"; the scope is that table only. Reason: Claude Code loads the plugin folder on its own, so it cannot import `@helm/core`, and two of the lines ("unreachable", "too long") are shown exactly when Helm cannot be asked for its text.
- **Tests:** Vitest runs every `*.test.ts` (and the web's `*.test.tsx`); Jest with jest-expo and React Native Testing Library runs `apps/mobile/src/**/*.test.tsx`. `pnpm test` runs both.
