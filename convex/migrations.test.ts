// The deploy's migration series (convex/migrations.ts). Empty since the
// pull-clock backfill retired (APP-2148): `status` must list nothing, so
// the workflows' Run migrations step skips `runAll`.
import migrationsTest from "@convex-dev/migrations/test";
import { expect, it } from "vitest";
import { setup } from "../test/helm";
import { internal } from "./_generated/api";

it("lists no migration, so the deploy step skips runAll", async () => {
	const t = setup();
	migrationsTest.register(t);
	expect(await t.query(internal.migrations.status, {})).toEqual([]);
});
