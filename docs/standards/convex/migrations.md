---
type: standard
kind: capability
description: Steps and starter code for a Convex schema change and its backfill with the migrations component.
version: 1.0.0
applies_to: [backend]
---

# Convex migrations

Supporting detail for [Convex migrations](../convex.md#migrations). Deploy workflow steps belong to [deployments](../deployments.md).

## Implementation

1. Write the data model: tables, relations, and what happens to existing data. Build to it and record each deviation there.
2. Widen: add an optional field or a new table. Widen and backfill keep working for the web app the last deploy shipped and for every native build still on phones. Before the backfill starts, every backend write path populates and maintains the new field, including writes from older clients. A completed migration skips later writes.
3. Backfill: define it with `migrations.define` in `convex/migrations.ts`. `migrateOne` changes nothing on a row already done. It runs in the component's batches (100 documents by default; set a smaller `batchSize` for large documents) and resumes from its cursor after a failure. Its comment names what retires it, usually the narrow PR.
4. Test it with convex-test: a row before and after, and a second run that changes nothing. Its errors name ids, never user content; keep raw errors out of deployment logs and summaries.
5. Add it to the one series, exported as `runAll` (`migrations.runner(series)`) and `status` (an internal query returning `migrations.getStatus` for that series). The production job and the dev push run `runAll` after `convex deploy` and before the Worker deploy, then wait on `status` until each migration is complete. A failed migration stops its run before the Worker step, so the new backend serves the old web app until it is fixed.
6. Switch readers, then narrow in a later deploy: make the field required or drop what an old client reads. The PR's `Schema step:` line (`widen`, `backfill` or `narrow`) names the migrations it adds or depends on; a narrow PR links the production run whose summary shows each one `success` and confirms no supported client depends on the old shape.
7. Once the narrow PR has merged and every deployment's run shows the migration complete, remove it from the series and the file.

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

const series: MigrationFunctionReference[] = [internal.migrations.backfillNoteSearchText];
export const runAll = migrations.runner(series);
export const status = internalQuery({ args: {}, handler: (ctx) => migrations.getStatus(ctx, { migrations: series }) });
```

## Exceptions

- A backfill that cannot be a component migration, because it needs an outside secret or service (an identity provider's key, a third-party API), is an internal action Eric runs by hand, as a hand step with the exact command. It is idempotent and batched like a migration, and its PR says why the workflow cannot run it.

## Verify

- A deploy run that adds or depends on a migration shows it `success`, with its count, in the run summary's Migrations table.
