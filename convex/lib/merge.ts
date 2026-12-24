/**
 * Reading newest first within a read budget (APP-2120). Convex limits one
 * query or mutation to 16 MiB read, and a worst-case item is about 100 KB,
 * so a list that joins items counts the rows it reads. `for await` on a
 * query may fetch ahead of what it yields, so these helpers read in exact
 * `.take(n)` chunks and count every row they fetched.
 */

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
 * Streams one index range newest first in chunks of `chunk` rows. Every row
 * fetched is yielded exactly once, ties included, so a caller counting what
 * it pulled counts what was read, plus at most one chunk read ahead.
 */
export async function* chunkedDesc<T>(
	reads: ChunkReads<T>,
	key: (row: T) => Cursor,
	chunk: number,
): AsyncGenerator<T> {
	let rows = await reads.first(chunk);
	for (;;) {
		for (const row of rows) yield row;
		const last = rows.at(-1);
		if (rows.length < chunk || last === undefined) return;
		const after = key(last);
		rows = await reads.ties(after, chunk);
		if (rows.length < chunk)
			rows = [...rows, ...(await reads.older(after, chunk - rows.length))];
	}
}
