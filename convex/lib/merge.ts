import { getDocumentSize } from "convex/values";

/**
 * Reading newest first within a read budget (APP-2120). Convex limits one
 * query or mutation to 16 MiB read, and a worst-case item is about 160 KB
 * (every text field full, twelve links and twelve refs of 2,048-character
 * URLs), so a list that joins items counts the bytes it reads. `for await`
 * on a query may fetch ahead of what it yields, so these helpers read in
 * exact `.take(n)` chunks and count every row they fetched.
 */

/**
 * What a list may read before it stops: 11 MiB. A list checks `spent` before
 * each row, so it overshoots by at most one chunk it pulled (10 items, about
 * 1.6 MB) and one row's own reads (its answer and up to 26 deliveries, about
 * 0.2 MB): about 13.4 MB, under Convex's 16 MiB with room for what the
 * function reads besides.
 */
export const LIST_READ_BYTES = 11 * 1024 * 1024;

/** Documents a list may read: far under Convex's 32,000. */
export const LIST_READ_DOCS = 4000;

/** Bytes and documents read so far, against a list's budget. */
export class ReadBudget {
	private bytes = 0;
	private docs = 0;

	constructor(
		private readonly maxBytes = LIST_READ_BYTES,
		private readonly maxDocs = LIST_READ_DOCS,
	) {}

	/** Counts rows that were read and hands them back. */
	count<T extends object>(rows: T[]): T[] {
		for (const row of rows) {
			// Convex's own estimate of a document's size, as it counts reads.
			this.bytes += getDocumentSize(
				row as Parameters<typeof getDocumentSize>[0],
			);
			this.docs++;
		}
		return rows;
	}

	/** Counts one row that was read, if any, and hands it back. */
	one<T extends object>(row: T | null): T | null {
		if (row) this.count([row]);
		return row;
	}

	/** True once the list should stop reading. */
	get spent(): boolean {
		return this.bytes >= this.maxBytes || this.docs >= this.maxDocs;
	}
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
}

/**
 * The three reads behind one index range, ordered newest first by a field
 * and then `_creationTime`: the first `n` rows, then after a cursor the rows
 * that tie on the field but were created earlier, then the older rows.
 */
export type ChunkReads<T> = {
	first: (n: number) => Promise<T[]>;
	ties: (after: Cursor, n: number) => Promise<T[]>;
	older: (after: Cursor, n: number) => Promise<T[]>;
};

/**
 * Streams one index range newest first in chunks of `chunk` rows, counting
 * every row fetched in `budget`. Every row fetched is yielded exactly once,
 * ties included, and a chunk is only fetched when the caller pulls past the
 * last one, so a caller that stops once `budget` is spent read at most one
 * chunk past it.
 */
export async function* chunkedDesc<T extends object>(
	reads: ChunkReads<T>,
	key: (row: T) => Cursor,
	chunk: number,
	budget: ReadBudget,
): AsyncGenerator<T> {
	let rows = budget.count(await reads.first(chunk));
	for (;;) {
		for (const row of rows) yield row;
		const last = rows.at(-1);
		if (rows.length < chunk || last === undefined) return;
		const after = key(last);
		rows = budget.count(await reads.ties(after, chunk));
		if (rows.length < chunk)
			rows = [
				...rows,
				...budget.count(await reads.older(after, chunk - rows.length)),
			];
	}
}
