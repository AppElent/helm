---
type: standard
kind: capability
description: Read when writing or reviewing Convex functions, schema changes, migrations, seeds, tests, or account deletion and export.
version: 4.1.0
applies_to: [backend]
---

# Convex backend

Every public function authenticates and validates its caller, fails with a keyed error, and is covered by a convex-test test.

## Rules

### Auth and visibility

- Anyone with the deployment URL can call a public `query`, `mutation`, or `action`. Each resolves its caller through one helper module, `convex/lib/auth.ts`: `requireUserId(ctx)` throws the keyed `signInRequired` error, and `getOptionalUserId(ctx)` serves reads that are deliberately public. Never read `ctx.auth` ad hoc and never fall back to a shared account.
- Scoped data (a group, a household) is authorized in one access module, from the id or slug the caller passed: resolve the scope, check membership, then read. Never use a stored "active" scope or fall back to another scope the caller belongs to. Keep "unknown" and "not a member" distinct for the UI without telling a stranger that the scope exists.
- Changing shared data, such as a catalog entry, needs a signed-in caller and an explicit edit rule (creator, member, or admin). Refuse deleting a row that other users' data references.
- Functions no client calls (seeds, migrations, scheduled jobs, crons, webhook helpers, `--preview-run` targets) are `internalQuery`, `internalMutation`, or `internalAction`, called through `internal.*`.

### Validators and errors

- Every public function declares `args` and `returns` validators. Bound free-text and opaque strings by length, and use `v.id(table)` for ids.
- A failure the user should see throws `new ConvexError({ code, params? })`. The `code` type is `keyof Messages["serverErrors"]` from the shared message catalog in `packages/core`, so an unknown code fails typecheck. Never throw English text or a bare string.
- Clients render errors through one shared helper, `errorMessage(messages, caught, fallback)`. A value without a known code (network failure, crash, invariant) shows the fallback, so raw server text never reaches the UI. Error reporting skips `ConvexError` as an expected outcome and reports everything else; backend failure forwarding follows [Sentry monitoring](sentry-monitoring.md).

### Tests

- Test functions with `convex-test` under Vitest, in a project with `environment: "edge-runtime"` (`@edge-runtime/vm`) that includes `convex/**/*.test.ts`.
- Every public function has a test for its unauthenticated or non-member call (with and without `t.withIdentity(...)`).

### Migrations

- A schema change starts from a written data model, reviewed before the build (tables, relations, and what happens to existing data). Build to it and record a deviation there. Developer-home `RUNBOOK.md` § Decisions says when Eric chooses it.
- Change schema in steps that each deploy cleanly: widen (add an optional field or a new table), backfill, switch readers, then narrow in a later deploy. Widen and backfill keep every supported client working: the web app the last deploy shipped and every native build still on phones. Before the backfill starts, update every backend write path to populate and maintain the new field, including writes from older clients. Completed migrations skip later writes. A failed migration stops its deploy run before the Worker step, so the new backend serves the old web app until it is fixed.
- A schema PR declares its step on a `Schema step:` line under its `Risk:` line: `widen`, `backfill` or `narrow`, with the migrations it adds or depends on. A narrow PR, which makes a backfilled field required or drops what an old client reads, links the production deploy run whose summary shows each of those migrations `success`, and confirms that no supported client depends on the old shape. Developer-home `RUNBOOK.md` § Policy says when Eric merges it.
- A backfill is a migration of the Convex migrations component (`@convex-dev/migrations`), defined with `migrations.define` in `convex/migrations.ts`. It is idempotent (`migrateOne` changes nothing on a row already done), runs in the component's batches (100 documents by default; set a smaller `batchSize` for large documents) and resumes from its cursor after a failure. Its comment names what retires it, usually the narrow PR. Test it with convex-test: a row before and after, and a second run that changes nothing. Its errors name ids, never user content. Keep raw errors out of deployment logs and summaries.
- `convex/migrations.ts` lists every migration a deploy runs, in order, in one series, exported twice: `runAll` (`migrations.runner(series)`) and `status` (an internal query returning `migrations.getStatus` for the same series). The production job and the dev push run `runAll` after `convex deploy` and before the Worker deploy, then wait on `status` until each migration is complete ([deployments](deployments.md)). No person and no request runs a production backfill. Once the narrow PR has merged and every deployment's run shows the migration complete, remove it from the series and the file.
- Exception: a backfill that cannot be a component migration, because it needs an outside secret or service (an identity provider's key, a third-party API), is an internal action that Eric runs by hand, as a hand step with the exact command. It is idempotent and batched like a migration, and its PR says why the workflow cannot run it.

### Account deletion and export

- Account deletion is a public mutation that deletes the caller's personal data, stored files included, in resumable bounded batches; the client repeats it until it returns `done`. It takes the caller's `expectedSubject` and refuses when the signed-in subject differs, so an account switch mid-run cannot delete the wrong data. It reports blockers (active sessions, data others depend on) instead of half-deleting. Shared catalogs are untouched. When the whole account is deleted, the identity-provider (Clerk) user goes last, after the data.
- Right before the first deletion batch, after any prompt in between (such as the Apple sheet below), the client reloads the Clerk session (its factor ages are only as fresh as the last reload), checks for a recent sign-in with `session.checkAuthorization({ reverification: { level: "second_factor", afterMinutes: 5 } })` (a session that verified no second factor is judged by its first factor), and deletes nothing until it passes. This check in the app is what enforces the order: dev Clerk accepted `user.delete()` 11 minutes after sign-in (APP-528). Reference: Arcade Club, `AppElent/games` `packages/core/src/account-deletion.ts`.
- An iOS app offering Sign in with Apple revokes the Apple grant before deletion. A public action takes a fresh authorization code from the native Apple sheet, plus the bundle ID of the build that showed it, and calls Apple's revoke endpoint with credentials routed through [environments](environments.md). A failed revocation returns a stable code and does not block the deletion.
- Export and deletion are each driven by a registry keyed by every table, `{ [T in TableNames]: Treatment<T> }`: read by owner or scope, read under a parent, or excluded with a reason. A new table then fails typecheck until it states its treatment. Export reads in bounded pages, omits secrets and internal identifiers (auth subjects, invite codes, tokens), and shows other people only by display name.

### Catalogs and seeding

- Reference data is a committed catalog (JSON or TypeScript under `convex/`), written to the database by an idempotent internal seed that upserts by a stable key. It reruns safely on every deploy; the catalog wins over database edits.
- Seeds and preview runs make no network calls. A separate script refreshes a catalog from its external source and commits the result for review.
- A preview deployment runs one internal seed entry point (`--preview-run seedPreview:seedPreview`) that loads catalogs only. Per-user demo data needs an identity and is seeded on request. `convex run --identity` only runs public functions, so on a dev or worktree deployment (never production) push a throwaway public wrapper that calls the internal seed (`ctx.runAction(internal.seed.seedDummyData, {})`), run it with `convex run <file>:<name> --identity '{"subject":"user_…"}'`, then delete it and push again.

### Development deployments

- Worktrees share the dev deployment unless prepared with their own backend ([workspaces](workspaces.md)). A schema push to the shared deployment changes every worktree's backend, so push there only schema every open branch can run against; a schema change that breaks other branches gets its own backend.
- CI keeps the shared dev deployment on `main`: every merge that changes the backend pushes it there ([deployments](deployments.md)). A manual push of `main` to shared dev is only the fallback for a failed or missing run. A failed run can mean a branch left data on shared dev that `main`'s schema rejects; fix that data or that branch, not `main`.

### Generated API

- `convex/_generated` is committed and matches `convex/`. Regenerate it with `dev --once` (see below) in the same commit that adds, removes or renames a module.
- `pnpm check` runs [`check-convex-api.mjs`](convex/check-convex-api.mjs) from its installed path: `node docs/standards/convex/check-convex-api.mjs`. It compares the modules `api.d.ts` lists with the files Convex turns into modules, and fails with the fix. It needs no backend or download, and reads the default `api.d.ts` format (no `codegen.staticApi`).

### Local agent deployments

- Agents start a local backend with `CONVEX_AGENT_MODE=anonymous npx convex dev` (or `pnpm exec convex`). It runs on the machine and never touches a cloud deployment. Every Convex command an agent runs against it carries the same prefix, `env set`/`get`/`list` included.
- `convex.json` sets `"aiFiles": { "enabled": false }`. Without it, Convex 1.51 and later writes its own block into `AGENTS.md` on every `dev`, and each agent must revert it before a commit.
- The local backend runs as a background command, with the longest time limit the client allows (Claude Code: `run_in_background` with `timeout: 7200000`); the default limit stops it in the middle of a check. A new backend's first push fails until the app's required `env set` variables are set. Set them once `dev` prints its address, then wait for `Convex functions ready!` before seeding or calling functions. `codegen` needs a deployment: in a new worktree, regenerate with `dev --once`.
- Each app's `.claude/settings.json` allows exactly these prefixed commands, so they run without a prompt: `dev`, `dev:*`, `env set:*`, `env get:*`, `env list`, for both `npx convex` and `pnpm exec convex`. No other Convex command is allowed there.
- A `PreToolUse` hook, [`convex-local-guard.mjs`](convex/convex-local-guard.mjs) in `.claude/hooks/`, registered as `node "$CLAUDE_PROJECT_DIR/.claude/hooks/convex-local-guard.mjs"` with matcher `Bash` so it still runs after a `cd`, keeps those rules local. It lets through only plain, unquoted `dev` with local-only flags (`--once`, `--until-success`, `--verbose`, `--tail-logs`, `--typecheck=…`, `--codegen=…`) and `env list`, `env get NAME`, `env set NAME VALUE`. It also allows those commands inside the wrappers agents add: one leading `cd <path> &&` (or `;`) with a path that starts with `/`, `./` or `../`, and a trailing `2>&1` with one `| tail` or `| head`. The checks then use the folder the `cd` names, and after `;` also the current one, where the command runs if the `cd` fails. It never asks: nobody answers a prompt in an unattended T3 thread (APP-1822). It denies every other command that runs the prefix, with the reason and the way to run it. That covers other spellings (`pnpm convex`, `npx --no-install convex`, plain `convex`), more than one line, other shapes (`--configure`, `--start`, `--env-file`, quoting, chaining, …), the prefix after anything else (a compound command, or a wrapper such as `timeout`, whose subcommands the allow rules also match), unreadable hook input and `deploy`. It also denies any command when `CONVEX_DEPLOYMENT` (shell, `.env.local` or `.env`) is not an `anonymous:` or `local:` deployment, or when a deploy credential (`CONVEX_DEPLOY_KEY`, `CONVEX_DEPLOYMENT_TOKEN`, `CONVEX_SELF_HOSTED_URL`, `CONVEX_SELF_HOSTED_ADMIN_KEY`, `CONVEX_OVERRIDE_ACCESS_TOKEN`) appears there, since it wins over the selector. Dotenv files are read fail-closed: a credential name anywhere in them denies. A command that only names the prefix (`grep CONVEX_AGENT_MODE=anonymous …`) keeps the normal flow. The allow rules are only safe together with this hook; add both or neither.
- Migration from 3.x: copy the new guard into `.claude/hooks/` with the next toolkit sync, and add the `aiFiles` setting to `convex.json`. The hook settings stay the same. A command that used to prompt is now refused; Eric runs it himself, or the agent reruns it in an allowed shape.
- `convex deploy` and anything against a cloud deployment keep the normal permission flow. Production follows [deployments](deployments.md).

## Implementation

```ts
// convex/lib/errors.ts
import type { ServerErrorCode, ServerErrorParams } from "@app/core/errors";
import { ConvexError } from "convex/values";

export function appError(code: ServerErrorCode, params?: ServerErrorParams) {
  return new ConvexError(params ? { code, params } : { code });
}

// convex/lib/auth.ts
export async function requireUserId(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw appError("signInRequired");
  return identity.subject;
}
```

```ts
// convex/convex.config.ts: app.use(migrations), with
// import migrations from "@convex-dev/migrations/convex.config.js";

// convex/migrations.ts
import { Migrations, type MigrationFunctionReference } from "@convex-dev/migrations";
import { components, internal } from "./_generated/api.js";
import schema from "./schema.js";
import { internalQuery } from "./_generated/server.js";

export const migrations = new Migrations(components.migrations, { schema });

// APP-123 widen: fills notes.searchText. Retired by the APP-124 narrow once every deployment's run shows it complete.
export const backfillNoteSearchText = migrations.define({
  table: "notes",
  migrateOne: (_ctx, note) => (note.searchText === undefined ? { searchText: searchTextOf(note) } : undefined),
});

// Every migration a deploy runs, in order: the deploy runs runAll, then waits on status.
const series: MigrationFunctionReference[] = [internal.migrations.backfillNoteSearchText];
export const runAll = migrations.runner(series);
export const status = internalQuery({ args: {}, handler: (ctx) => migrations.getStatus(ctx, { migrations: series }) });
```

```ts
// vitest.config.ts: one project among the app's others
{ extends: true, test: { name: "convex", include: ["convex/**/*.test.ts"], environment: "edge-runtime" } }
```

```ts
const EXPORT_TABLES: { [T in TableNames]: ExportTreatment<T> } = {
  users: { scope: "account", self: true, omit: ["clerkId"] },
  entries: { scope: "account", index: "by_user" },
  sessions: { exclude: "Expires within a day; holds no user content." },
};
```

An existing app adopts these rules per function as it touches it, but first fixes public functions without an auth call (`git grep -L "requireUserId\|getOptionalUserId" convex/*.ts`) as security bugs. Introduce the registries when building export or deletion.

## Verify

- `git grep -n "ctx.auth.getUserIdentity" convex` matches only the auth helper module.
- `pnpm check` runs the generated API check, and adding a module without regenerating makes it fail.
- The check misses output that differs between Convex CLI versions. An app that must catch that adds a CI step that regenerates against a throwaway local backend and fails on a diff.
- Every public function has `args` and `returns`; every `ConvexError` passes an object with a `code`.
- The convex Vitest project runs in CI and includes an unauthenticated test per public function.
- Adding a table to the schema fails typecheck until the export and deletion registries state its treatment.
- A preview deploy seeds with no outbound network access.
- A deploy run that adds or depends on a migration shows it `success`, with its count, in the run summary's Migrations table.

## Migration

From 4.0: add `node docs/standards/convex/check-convex-api.mjs` to `pnpm check`, run it, and commit regenerated `convex/_generated` if it fails. Remove an app's own copy of the same check.

From 2.5: a backfill is a component migration the deploy runs, no longer a command Eric runs with `--prod` (owner decision, 9 Dec 2026, APP-1365). Before an app's next backfill, install `@convex-dev/migrations`, move `convex/migrations.ts` to the series with `runAll` and `status`, and add the Run migrations step to both workflows ([deployments](deployments.md)). An old hand-run backfill still outstanding moves to a component migration, or, when it needs an outside secret, stays a hand step under the exception.
