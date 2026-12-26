import type { QueryCtx } from "../_generated/server";

/** Leave room for the next item (including legacy expanded URLs), its
 * answer, rule and deliveries, and advancing one index stream. Count the
 * entire transaction, including reads for rows excluded by a filter. */
export async function pageFull(ctx: QueryCtx) {
	const { bytesRead, documentsRead, databaseQueries } =
		await ctx.meta.getTransactionMetrics();
	return (
		bytesRead.used >= 11 * 1024 * 1024 ||
		documentsRead.used >= 4000 ||
		databaseQueries.used >= 3800
	);
}

/** Where a stream ordered by `(value, _creationTime)`, newest first, stopped. */
export type Cursor = { value: number; creation: number };

/** Positive when `a` comes before (is newer than) `b`. */
function newer(a: Cursor, b: Cursor) {
	return a.value - b.value || a.creation - b.creation;
}

/**
 * Merges streams that are each ordered newest first by `key` (a value, then
 * `_creationTime`, as an index ends) into one stream in that order. Each
 * stream is pulled one row at a time, so a caller that stops early pulled
 * only what it looked at plus one row per stream.
 */
export async function* mergeDesc<T>(
	streams: AsyncIterable<T>[],
	key: (row: T) => Cursor,
): AsyncGenerator<T> {
	const iterators = streams.map((s) => s[Symbol.asyncIterator]());
	try {
		const heads = await Promise.all(iterators.map((it) => it.next()));
		for (;;) {
			let best: { index: number; value: T } | undefined;
			for (let i = 0; i < heads.length; i++) {
				const head = heads[i];
				if (head.done) continue;
				if (!best || newer(key(head.value), key(best.value)) > 0)
					best = { index: i, value: head.value };
			}
			if (!best) return;
			yield best.value;
			heads[best.index] = await iterators[best.index].next();
		}
	} finally {
		await Promise.all(iterators.map((it) => it.return?.()));
	}
}
