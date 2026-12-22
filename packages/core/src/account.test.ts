import { describe, expect, it, vi } from "vitest";
import {
	accountExportFileName,
	collectAccountExport,
	deleteAllAccountData,
	type ExportCursor,
} from "./account.ts";

describe("collectAccountExport", () => {
	it("follows the cursor across pages and tables", async () => {
		const pages = [
			{ table: "items", rows: [1, 2], next: { table: "items", cursor: "c" } },
			{ table: "items", rows: [3], next: { table: "audit", cursor: null } },
			{ table: "audit", rows: [], next: null },
		];
		const seen: (ExportCursor | undefined)[] = [];
		const result = await collectAccountExport(async (cursor) => {
			seen.push(cursor);
			const page = pages.shift();
			if (!page) throw new Error("read past the end");
			return page;
		}, new Date("2026-12-21T10:00:00Z"));
		expect(seen).toEqual([
			undefined,
			{ table: "items", cursor: "c" },
			{ table: "audit", cursor: null },
		]);
		expect(result).toEqual({
			app: "helm",
			format: 1,
			exportedAt: "2026-12-21T10:00:00.000Z",
			tables: { items: [1, 2, 3], audit: [] },
		});
	});

	it("stops a cursor that never ends", async () => {
		await expect(
			collectAccountExport(async () => ({
				table: "items",
				rows: [],
				next: { table: "items", cursor: "same" },
			})),
		).rejects.toThrow();
	});
});

describe("accountExportFileName", () => {
	it("uses the local date", () => {
		expect(accountExportFileName(new Date(2026, 0, 5, 23, 0))).toBe(
			"helm-export-2026-01-05.json",
		);
	});
});

describe("deleteAllAccountData", () => {
	it("calls again until done", async () => {
		const call = vi
			.fn()
			.mockResolvedValueOnce({ done: false })
			.mockResolvedValueOnce({ done: true });
		await deleteAllAccountData(call);
		expect(call).toHaveBeenCalledTimes(2);
	});

	it("passes a failure on, so the screen can say so", async () => {
		await expect(
			deleteAllAccountData(async () => {
				throw new Error("offline");
			}),
		).rejects.toThrow("offline");
	});

	it("reports each batch that returned, so a later failure is a partial delete", async () => {
		const onBatch = vi.fn();
		const call = vi
			.fn()
			.mockResolvedValueOnce({ done: false })
			.mockRejectedValueOnce(new Error("offline"));
		await expect(deleteAllAccountData(call, onBatch)).rejects.toThrow(
			"offline",
		);
		expect(onBatch).toHaveBeenCalledTimes(1);
	});
});
