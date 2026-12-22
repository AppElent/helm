import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, query } from "./_generated/server";
import {
	type AccountTable,
	exportRow,
	OWNED_TABLES,
	ownedRows,
} from "./lib/accountData";
import { isDeleted } from "./lib/accountDeletion";
import { requireAppCaller } from "./lib/auth";
import { appError } from "./lib/errors";
import { requireRecentSignIn } from "./lib/recentSignIn";

/**
 * Delete Helm data and export it (APP-1953). Helm deletes only its own data:
 * the AppElent account (Clerk) is shared by every AppElent app and stays, so
 * there is no Clerk deletion and no Sign in with Apple revocation here. The
 * account portal (APP-483) deletes the whole account.
 */

/** Rows per deletion batch: items and answers carry markdown, so stay small. */
const DELETE_BATCH = 200;
/** Batches per `deleteData` call; the client calls again until `done`. */
const BATCHES_PER_CALL = 25;
/** Rows per export page. */
const EXPORT_PAGE = 100;
/**
 * Bytes one batch or page reads, well under Convex's 16 MiB per
 * transaction: a row can be up to 1 MiB, and a setup proposal can hold many
 * long templates, so a row count alone does not bound a batch.
 */
const BYTES_PER_BATCH = 4 * 1024 * 1024;

const MAX_SUBJECT = 200;
const MAX_TOKEN = 8192;
const MAX_CURSOR = 4096;

/**
 * Deletes every Helm row the signed-in caller owns, after a sign-in in the
 * last five minutes (`sessionToken`, `lib/recentSignIn.ts`). `expectedSubject`
 * is the Clerk user id the client showed this for: another signed-in account
 * is refused with `accountChanged`, so an account switch mid-run cannot
 * delete the wrong data. Runs bounded batches and returns `done: false` when
 * rows are left; calling again resumes where it stopped.
 */
export const deleteData = action({
	args: { expectedSubject: v.string(), sessionToken: v.string() },
	returns: v.object({ done: v.boolean() }),
	handler: async (ctx, { expectedSubject, sessionToken }) => {
		const caller = await requireAppCaller(ctx);
		if (expectedSubject.length > MAX_SUBJECT || sessionToken.length > MAX_TOKEN)
			throw appError("invalidInput");
		if (caller.userId !== expectedSubject) throw appError("accountChanged");
		await requireRecentSignIn(sessionToken, caller.userId);
		for (let batch = 0; batch < BATCHES_PER_CALL; batch++) {
			const { done } = await ctx.runMutation(internal.account.deleteBatch, {
				expectedSubject,
			});
			if (done) return { done: true };
		}
		return { done: false };
	},
});

/**
 * One bounded batch of `deleteData`, in registry order. Checks the caller
 * again: it runs with the action's identity, which must still be the
 * expected account.
 */
export const deleteBatch = internalMutation({
	args: { expectedSubject: v.string() },
	returns: v.object({ done: v.boolean() }),
	handler: async (ctx, { expectedSubject }) => {
		const caller = await requireAppCaller(ctx);
		if (caller.userId !== expectedSubject) throw appError("accountChanged");
		let rows = DELETE_BATCH;
		let bytes = BYTES_PER_BATCH;
		for (const table of OWNED_TABLES) {
			// Read lazily, one row at a time, so the batch stops at whichever
			// budget runs out first; the first row is always deleted.
			for await (const row of ownedRows(ctx.db, table, caller.userId)) {
				if (rows === 0 || bytes <= 0) return { done: false };
				await ctx.db.delete(row._id as Id<AccountTable>);
				rows -= 1;
				// UTF-16 length times 3 is never less than the UTF-8 size.
				bytes -= JSON.stringify(row).length * 3;
			}
		}
		// In the same transaction as the last delete: from here on every
		// write that would start new data is refused (`refuseIfDeleted`).
		if (!(await isDeleted(ctx, caller.userId)))
			await ctx.db.insert("accountDeletions", {
				owner: caller.userId,
				deletedAt: Date.now(),
			});
		return { done: true };
	},
});

const cursorValidator = v.object({
	table: v.string(),
	cursor: v.union(v.string(), v.null()),
});

/**
 * One page of the signed-in caller's export, walking the owned tables in
 * registry order. Start without `cursor`; pass `next` until it is null. Rows
 * leave out secrets, ciphers, tokens and auth subjects (`lib/accountData.ts`).
 * Connected apps are refused: the export stays in the Helm app. Every page
 * names the account that started the export (`expectedSubject`), so an
 * account switch mid-export cannot mix two accounts in one file.
 */
export const exportPage = query({
	args: { expectedSubject: v.string(), cursor: v.optional(cursorValidator) },
	returns: v.object({
		table: v.string(),
		rows: v.array(v.any()),
		next: v.union(cursorValidator, v.null()),
	}),
	handler: async (ctx, { expectedSubject, cursor }) => {
		const caller = await requireAppCaller(ctx);
		if (expectedSubject.length > MAX_SUBJECT) throw appError("invalidInput");
		if (caller.userId !== expectedSubject) throw appError("accountChanged");
		const index = cursor
			? OWNED_TABLES.indexOf(cursor.table as AccountTable)
			: 0;
		if (index < 0 || (cursor?.cursor?.length ?? 0) > MAX_CURSOR)
			throw appError("invalidInput");
		const table = OWNED_TABLES[index] as AccountTable;
		const page = await ownedRows(ctx.db, table, caller.userId).paginate({
			cursor: cursor?.cursor ?? null,
			numItems: EXPORT_PAGE,
			maximumBytesRead: BYTES_PER_BATCH,
		});
		const following = OWNED_TABLES[index + 1];
		const next = !page.isDone
			? { table, cursor: page.continueCursor }
			: following
				? { table: following, cursor: null }
				: null;
		return {
			table,
			rows: page.page.map((row) => exportRow(table, row as Doc<AccountTable>)),
			next,
		};
	},
});
