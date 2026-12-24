import { describe, expect, it } from "vitest";
import { chunkedDesc, mergeDesc } from "./merge";

type Row = { _id: string; at: number };

async function* from<T>(rows: T[]) {
	for (const row of rows) yield row;
}

async function all<T>(stream: AsyncIterable<T>) {
	const out: T[] = [];
	for await (const row of stream) out.push(row);
	return out;
}

/** A fake index read over rows sorted newest first, counting rows read. */
function reader(rows: Row[]) {
	const sorted = [...rows].sort((a, b) => b.at - a.at);
	const reads: number[] = [];
	const read = async (bound: number | undefined, n: number) => {
		const page = sorted
			.filter((row) => bound === undefined || row.at <= bound)
			.slice(0, n);
		reads.push(page.length);
		return page;
	};
	return { read, reads };
}

describe("mergeDesc", () => {
	it("merges newest first and handles empty streams", async () => {
		const merged = await all(
			mergeDesc([from([9, 4, 1]), from<number>([]), from([8, 7, 2])], (n) => n),
		);
		expect(merged).toEqual([9, 8, 7, 4, 2, 1]);
	});

	it("reads only one row ahead per stream when the caller stops", async () => {
		let pulled = 0;
		async function* counted(rows: number[]) {
			for (const row of rows) {
				pulled++;
				yield row;
			}
		}
		for await (const n of mergeDesc(
			[counted([10, 9, 8, 7]), counted([6, 5, 4])],
			(n) => n,
		))
			if (n === 9) break;
		// 10 and 9 read on the first stream, 6 ahead on the second; 8 never.
		expect(pulled).toBe(3);
	});
});

describe("chunkedDesc", () => {
	it("streams every row once, in order, across chunks", async () => {
		const rows = Array.from({ length: 25 }, (_, i) => ({
			_id: `r${i}`,
			at: i,
		}));
		const { read, reads } = reader(rows);
		const out = await all(chunkedDesc(read, (row) => row.at, 10));
		expect(out.map((row) => row.at)).toEqual(
			Array.from({ length: 25 }, (_, i) => 24 - i),
		);
		// 10, then 10 + the boundary row again, then what is left.
		expect(reads).toEqual([10, 11, 6]);
	});

	it("neither loses nor repeats rows that tie on the boundary", async () => {
		const rows = [
			...Array.from({ length: 5 }, (_, i) => ({ _id: `a${i}`, at: 50 })),
			...Array.from({ length: 4 }, (_, i) => ({ _id: `b${i}`, at: 40 })),
			{ _id: "c", at: 10 },
		];
		const { read } = reader(rows);
		const out = await all(chunkedDesc(read, (row) => row.at, 3));
		expect(out.map((row) => row._id).sort()).toEqual(
			rows.map((row) => row._id).sort(),
		);
		expect(new Set(out.map((row) => row._id)).size).toBe(rows.length);
		expect(out.map((row) => row.at)).toEqual([
			50, 50, 50, 50, 50, 40, 40, 40, 40, 10,
		]);
	});

	it("reads no further chunk once the caller stops", async () => {
		const rows = Array.from({ length: 100 }, (_, i) => ({
			_id: `r${i}`,
			at: i,
		}));
		const { read, reads } = reader(rows);
		for await (const row of chunkedDesc(read, (r) => r.at, 10))
			if (row.at === 95) break;
		expect(reads).toEqual([10]);
	});
});
