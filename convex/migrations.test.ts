// The deploy's migration series (convex/migrations.ts). Empty since the
// pull-clock backfill retired (APP-2148): `status` must list nothing, also
// with completed migrations in the component, so the workflows' Run
// migrations step skips `runAll`.
import migrationsTest from "@convex-dev/migrations/test";
import { defineTestApp } from "convex-test";
import { expect, it } from "vitest";
import { migrations, status } from "./migrations";
import schema from "./schema";

it("lists no completed migration from outside the series", async () => {
	const { createTest, internal } = defineTestApp({
		schema,
		components: { migrations: migrationsTest },
	}).defineModules({
		migrations: {
			status,
			// A test-only stand-in for a retired migration.
			retired: migrations.define({ table: "items", migrateOne: () => {} }),
		},
	});
	const t = createTest();
	const result = await t.run((ctx) =>
		migrations.runOne(ctx, internal.migrations.retired),
	);
	expect(result.state).toBe("success");
	expect(await t.query(internal.migrations.status, {})).toEqual([]);
});
