/**
 * Test data (APP-2270, docs/standards/test-data.md): an account on
 * TEST_DATA_EMAILS loads and clears marked test items from Instellingen,
 * production included.
 *
 * Marking: only `items` carry `isTestData: true`. A test item is a container:
 * its answers, notes and audit rows (and any delivery, thread start or open
 * marker, though none is ever made) go with it, so what the user adds to a
 * test item is test data too. `clear` selects through `by_owner_isTestData`,
 * the caller and the marker together, so real items and another account's
 * test data survive.
 *
 * A test item never leaves Helm: it has no callback and no ref URL, it is
 * posted under `TEST_DATA_CLIENT_ID`, which no OAuth client has, and the
 * guards in `lib/deliveries.ts`, `lib/push.ts`, `lib/delegation.ts`,
 * `lib/limits.ts` and `lib/items.ts` (`hiddenFrom`) keep it from deliveries,
 * pushes, default and delegated answers, the account's limits and every
 * connected app. Its answers and notes are stored already acknowledged
 * (`waiting: false`), so no agent picks them up.
 */
import {
	TEST_DATA_AGENT,
	TEST_DATA_APP,
	TEST_DATA_CLIENT_ID,
	TEST_DATA_ITEMS,
	TEST_DATA_KEY_PREFIX,
} from "@helm/core/test-data";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { type MutationCtx, mutation, query } from "./_generated/server";
import { appKeyOf } from "./items";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { requireAppCaller, testDataAllowed } from "./lib/auth";
import { appError } from "./lib/errors";

const HOUR = 3_600_000;

/**
 * Whether this account may load and clear test data: Settings shows the
 * section only then. Signed out is `false`, not an error: the gate resolves
 * the caller itself, through `lib/auth.ts`.
 */
export const availability = query({
	args: {},
	returns: v.object({ available: v.boolean() }),
	handler: async (ctx) => {
		const available = await testDataAllowed(ctx);
		return { available };
	},
});

/** The gate again, in every write: `testDataUnavailable` when it says no. */
async function requireTestData(ctx: MutationCtx) {
	if (!(await testDataAllowed(ctx))) throw appError("testDataUnavailable");
}

/** Deletes every row that hangs off one test item, then the item. */
async function removeItem(ctx: MutationCtx, itemId: Id<"items">) {
	const answers = await ctx.db
		.query("answers")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.collect();
	for (const answer of answers) {
		const deliveries = await ctx.db
			.query("deliveries")
			.withIndex("by_answer", (q) => q.eq("answerId", answer._id))
			.collect();
		for (const delivery of deliveries) await ctx.db.delete(delivery._id);
		await ctx.db.delete(answer._id);
	}
	const children = await Promise.all([
		ctx.db
			.query("notes")
			.withIndex("by_item_at", (q) => q.eq("itemId", itemId))
			.collect(),
		ctx.db
			.query("audit")
			.withIndex("by_item", (q) => q.eq("itemId", itemId))
			.collect(),
		ctx.db
			.query("openPosts")
			.withIndex("by_item", (q) => q.eq("itemId", itemId))
			.collect(),
		ctx.db
			.query("threadStarts")
			.withIndex("by_item", (q) => q.eq("itemId", itemId))
			.collect(),
	]);
	for (const row of children.flat()) await ctx.db.delete(row._id);
	await ctx.db.delete(itemId);
}

/**
 * Removes the owner's test items with what hangs off them. One load writes
 * a handful of items with a few rows each (answers and notes are capped per
 * item), so this fits one transaction.
 */
async function clearOwner(ctx: MutationCtx, owner: string): Promise<number> {
	const items = await ctx.db
		.query("items")
		.withIndex("by_owner_isTestData", (q) =>
			q.eq("owner", owner).eq("isTestData", true),
		)
		.collect();
	for (const item of items) await removeItem(ctx, item._id);
	return items.length;
}

/** Replaces the caller's test items with a fresh set: twice leaves one set. */
export const load = mutation({
	args: {},
	returns: v.object({ items: v.number() }),
	handler: async (ctx) => {
		const owner = (await requireAppCaller(ctx)).userId;
		await requireTestData(ctx);
		await refuseIfDeleted(ctx, owner);
		await clearOwner(ctx, owner);
		const now = Date.now();
		for (const fixture of TEST_DATA_ITEMS) {
			const createdAt = now - fixture.hoursAgo * HOUR;
			const answeredAt = fixture.answer
				? now - fixture.answer.hoursAgo * HOUR
				: undefined;
			const itemId = await ctx.db.insert("items", {
				owner,
				origin: {
					type: "mcp",
					clientId: TEST_DATA_CLIENT_ID,
					agent: TEST_DATA_AGENT,
				},
				section: fixture.section,
				kind: fixture.kind,
				title: fixture.title,
				app: TEST_DATA_APP,
				appKey: appKeyOf(TEST_DATA_APP),
				why: fixture.why,
				summary: fixture.summary,
				checks: fixture.checks,
				details: fixture.details,
				question: fixture.question,
				options: fixture.options,
				recommended: fixture.recommended,
				links: [],
				refs: [],
				tier: fixture.tier,
				blocksWork: fixture.blocksWork,
				estimateMinutes: fixture.estimateMinutes,
				// Unique per load, so it never meets a key an agent used.
				dedupeKey: `${TEST_DATA_KEY_PREFIX}${fixture.key}:${now}`,
				postHash: "test-data",
				status: fixture.answer ? "answered" : "open",
				createdAt,
				updatedAt: answeredAt ?? createdAt,
				answeredAt,
				isTestData: true,
			});
			if (fixture.answer) {
				const option = fixture.options[fixture.answer.choiceIndex];
				if (!option) throw appError("invalidOption");
				await ctx.db.insert("answers", {
					owner,
					itemId,
					choice: option.label,
					choiceIndex: fixture.answer.choiceIndex,
					comment: fixture.answer.comment,
					via: "app",
					at: answeredAt ?? now,
					waiting: false,
				});
			}
			for (const [index, text] of (fixture.notes ?? []).entries())
				await ctx.db.insert("notes", {
					owner,
					itemId,
					text,
					at: createdAt + (index + 1) * HOUR,
					waiting: false,
				});
		}
		return { items: TEST_DATA_ITEMS.length };
	},
});

/** Removes only the caller's test items and what hangs off them. */
export const clear = mutation({
	args: {},
	returns: v.object({ items: v.number() }),
	handler: async (ctx) => {
		const owner = (await requireAppCaller(ctx)).userId;
		await requireTestData(ctx);
		return { items: await clearOwner(ctx, owner) };
	},
});
