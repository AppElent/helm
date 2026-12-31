---
type: standard
kind: capability
description: Read when writing or reviewing Convex functions, schema changes, migrations, seeds, tests, or account deletion and export.
version: 5.2.1
applies_to: [backend]
---

# Convex backend

## Rules

### Functions

- Anyone with the URL can call a public function, so each resolves its caller only via `convex/lib/auth.ts`: `requireUserId(ctx)` throws `signInRequired`; `getOptionalUserId(ctx)` serves deliberately public reads. No other `ctx.auth` reads (`check-project`), no shared-account fallback.
- One access module authorizes scoped data from the passed id or slug: resolve, check membership, read; never a stored "active" or other scope. Tell "unknown" from "not a member" without revealing the scope to strangers.
- Editing shared data needs sign-in and an explicit edit rule; refuse deleting rows others' data references.
- Functions no client calls (seeds, migrations, scheduled jobs, crons, webhook helpers, `--preview-run` targets) are `internal*`.
- Public functions declare `args` and `returns`, bound free-text and opaque strings by length, and use `v.id(table)`.
- User-facing failures throw `new ConvexError({ code, params? })`, `code` typed `keyof Messages["serverErrors"]`, never English text or a bare string.
- Clients render errors with `errorMessage(messages, caught, fallback)`, never raw server text. Report everything but `ConvexError` ([Sentry monitoring](sentry-monitoring.md)).
- Test each public function with `convex-test`, including an unauthenticated or non-member call. Existing apps first fix public functions lacking an auth call as security bugs ([starters](convex/functions.md)).

### Migrations

- A schema change follows a reviewed written data model and deploys in steps (widen, backfill, switch readers, later narrow), keeping supported clients (native builds too) working until narrow.
- Schema PRs state `Schema step:` under `Risk:`; a narrow PR links the production run showing its migrations `success`.
- A backfill is an idempotent `@convex-dev/migrations` migration in the `convex/migrations.ts` series the deploy runs ([deployments](deployments.md)). No person or request runs one on production, except Eric for one needing an outside secret. Steps, retirement, errors: [migrations](convex/migrations.md).

### Account deletion and export

- Deletion is a public mutation deleting the caller's data and files in resumable bounded batches until `done`. It refuses a subject other than `expectedSubject`, reports blockers instead of half-deleting, spares shared catalogs, and, when the whole account goes, deletes the Clerk user last.
- Right before the first batch, the client reloads the Clerk session and requires a recent sign-in (`level: "second_factor", afterMinutes: 5`); a session that verified no second factor is judged by its first factor. Clerk does not enforce this.
- Sign in with Apple apps revoke the grant first; a failed revocation returns a stable code and does not block deletion ([account deletion](convex/account-deletion.md)).
- Export and deletion each use a `{ [T in TableNames]: Treatment<T> }` registry. Export reads in bounded pages, omits secrets and internal identifiers, and names others only by display name.

### Seeds and deployments

- Reference data is a committed `convex/` catalog an idempotent internal seed upserts by stable key each deploy (catalog wins); a separate script refreshes it from source, committing for review.
- Seeds and previews make no network calls. Previews seed catalogs only; demo data reaches production only as [test data](test-data.md). Shared dev: [local backend](convex/local-backend.md#shared-dev-deployment).
- Commit `convex/_generated`, regenerated with `dev --once` in the commit that adds, removes or renames a module. [`check-convex-api.mjs`](convex/check-convex-api.mjs) in `pnpm check` only checks that `api.d.ts` lists exactly the modules.

### Local agent deployments

- Agents run a local backend with `CONVEX_AGENT_MODE=anonymous npx convex dev` (or `pnpm exec convex`) prefixing every Convex command against it.
- The [`convex-local-guard.mjs`](convex/convex-local-guard.mjs) hook checks only prefixed commands: it allows listed local shapes and denies others, or all while `CONVEX_DEPLOYMENT` is not local or a deploy credential is set. Add its allow rules only with it.
- `convex deploy` and anything against a cloud deployment keep the normal permission flow.

## Migration

From 4.1.0: recopy the guard to `.claude/hooks/`; older copies fail open through a symlinked path.
