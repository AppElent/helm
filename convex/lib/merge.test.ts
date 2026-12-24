import { describe, expect, it } from "vitest";
import {
	type ChunkReads,
	type Cursor,
	chunkedDesc,
	mergeDesc,
	ReadBudget,
} from "./merge";

type Row = { _id: string; at: number; created: number };
const key = (row: Row): Cursor => ({ value: row.at, creation: row.created });

async function* from<T>(rows: T[]) {
	for (const row of rows) yield row;
}

async function all<T>(stream: AsyncIterable<T>) {
	const out: T[] = [];
	for await (const row of stream) out.push(row);
	return out;
}

/** A fake index ordered by (at, created) newest first, counting rows read. */
function index(rows: Row[]): ChunkReads<Row> & { read: number[] } {
	const sorted = [...rows].sort((a, b) => b.at - a.at || b.created - a.created);
	const read: number[] = [];
	const take = (keep: (row: Row) => boolean, n: number) => {
		const page = sorted.filter(keep).slice(0, n);
		read.push(page.length);
		return Promise.resolve(page);
	};
	return {
		read,
		first: (n) => take(() => true, n),
		ties: (after, n) =>
			take((r) => r.at === after.value && r.created < after.creation, n),
		older: (after, n) => take((r) => r.at < after.value, n),
	};
}

const rows = (count: number, at: (i: number) => number): Row[] =>
	Array.from({ length: count }, (_, i) => ({
		_id: `r${i}`,
		at: at(i),
		created: i,
	}));

describe("mergeDesc", () => {
	it("merges newest first, ties by creation, and handles empty streams", async () => {
		const merged = await all(
			mergeDesc(
				[
					from([
						{ _id: "a", at: 9, created: 1 },
						{ _id: "b", at: 4, created: 2 },
					]),
					from<Row>([]),
					from([
						{ _id: "c", at: 9, created: 3 },
						{ _id: "d", at: 2, created: 4 },
					]),
				],
				key,
			),
		);
		expect(merged.map((r) => r._id)).toEqual(["c", "a", "b", "d"]);
	});

	it("pulls only one row ahead per stream when the caller stops", async () => {
		let pulled = 0;
		async function* counted(list: Row[]) {
			for (const row of list) {
				pulled++;
				yield row;
			}
		}
		for await (const row of mergeDesc(
			[counted(rows(4, (i) => 10 - i)), counted(rows(3, (i) => 6 - i))],
			key,
		))
			if (row.at === 9) break;
		// 10 and 9 on the first stream, 6 ahead on the second; 8 never.
		expect(pulled).toBe(3);
	});
});

describe("chunkedDesc", () => {
	it("streams every row once, in order, reading exactly what it yields", async () => {
		const reads = index(rows(25, (i) => i));
		const out = await all(chunkedDesc(reads, key, 10, new ReadBudget()));
		expect(out.map((r) => r.at)).toEqual(
			Array.from({ length: 25 }, (_, i) => 24 - i),
		);
		// First chunk, then ties (none) and older rows per later chunk.
		expect(reads.read).toEqual([10, 0, 10, 0, 5]);
		expect(reads.read.reduce((a, b) => a + b)).toBe(25);
	});

	it("moves through a long run of equal timestamps in fixed chunks", async () => {
		const reads = index([
			...rows(70, () => 50),
			{ _id: "old", at: 10, created: 99 },
		]);
		const out = await all(chunkedDesc(reads, key, 10, new ReadBudget()));
		expect(out).toHaveLength(71);
		expect(new Set(out.map((r) => r._id)).size).toBe(71);
		expect(out.at(-1)?._id).toBe("old");
		// Never more than one chunk per read, and every row read once.
		expect(Math.max(...reads.read)).toBeLessThanOrEqual(10);
		expect(reads.read.reduce((a, b) => a + b)).toBe(71);
	});

	it("reads no further chunk once the caller stops", async () => {
		const reads = index(rows(100, (i) => i));
		for await (const row of chunkedDesc(reads, key, 10, new ReadBudget()))
			if (row.at === 95) break;
		expect(reads.read).toEqual([10]);
	});
});

describe("ReadBudget", () => {
	it("is spent by bytes or by documents, and chunkedDesc counts every fetched row", async () => {
		const bytes = new ReadBudget(1000, 100);
		bytes.count([{ text: "x".repeat(600) }]);
		expect(bytes.spent).toBe(false);
		bytes.one({ text: "x".repeat(600) });
		expect(bytes.spent).toBe(true);

		const docs = new ReadBudget(1e9, 25);
		const reads = index(rows(40, (i) => 100 - i));
		for await (const _ of chunkedDesc(reads, key, 10, docs))
			if (docs.spent) break;
		// Stopped at the first row past 25 fetched: three chunks, 30 rows
		// (each later chunk is an empty ties read, then the older rows).
		expect(reads.read).toEqual([10, 0, 10, 0, 10]);
		expect(docs.spent).toBe(true);
	});
});
