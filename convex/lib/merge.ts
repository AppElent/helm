/**
 * Merges streams that are each ordered newest first into one stream ordered
 * newest first by `key`. Each stream is read one row at a time, so a caller
 * that stops early reads only the rows it looked at (plus one ahead per
 * stream): a Convex query streams its pages, so this keeps reads bounded.
 */
export async function* mergeDesc<T>(
	streams: AsyncIterable<T>[],
	key: (row: T) => number,
): AsyncGenerator<T> {
	const iterators = streams.map((s) => s[Symbol.asyncIterator]());
	const heads = await Promise.all(iterators.map((it) => it.next()));
	for (;;) {
		let best = -1;
		for (let i = 0; i < heads.length; i++) {
			const head = heads[i];
			if (head.done) continue;
			const current = heads[best];
			if (best < 0 || (!current.done && key(head.value) > key(current.value)))
				best = i;
		}
		if (best < 0) return;
		const head = heads[best];
		if (head.done) return;
		yield head.value;
		heads[best] = await iterators[best].next();
	}
}

/**
 * Streams rows newest first in chunks of `chunk`, through `read`: a query on
 * an index that ends in the field `key` reads, ordered descending, bounded
 * by `.lte(field, bound)` when `bound` is set, taking `n` rows. Unlike
 * `for await` on a query, which may fetch ahead, this reads exactly the rows
 * it took, so a caller with a read budget knows what it spent.
 *
 * Rows that share the boundary value are read again in the next chunk and
 * skipped, so ties are neither lost nor repeated.
 */
export async function* chunkedDesc<T extends { _id: string }>(
	read: (bound: number | undefined, n: number) => Promise<T[]>,
	key: (row: T) => number,
	chunk: number,
): AsyncGenerator<T> {
	let bound: number | undefined;
	let atBound = new Set<string>();
	for (;;) {
		const n = chunk + atBound.size;
		const rows = await read(bound, n);
		for (const row of rows) {
			if (atBound.has(row._id)) continue;
			const value = key(row);
			if (value !== bound) {
				bound = value;
				atBound = new Set();
			}
			atBound.add(row._id);
			yield row;
		}
		if (rows.length < n) return;
	}
}
