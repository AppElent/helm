import { describe, expect, it } from "vitest";
import {
	failingSource,
	failingSourceKey,
	type SourceView,
	sectionHasSource,
	sourceErrorOf,
} from "./sources.ts";

describe("sources", () => {
	it("names the first failing source a hidden list or set does not cover", () => {
		const failing = {
			id: "s2",
			enabled: true,
			lastError: "unreachable",
		} as SourceView;
		const off = {
			id: "s1",
			enabled: false,
			lastError: "revoked",
		} as SourceView;
		expect(failingSource([off, failing], [])?.id).toBe("s2");
		expect(failingSourceKey(failing)).toBe("s2:unreachable");
		expect(
			failingSource([failing], new Set(["s2:unreachable"])),
		).toBeUndefined();
		expect(failingSource([failing], ["s2:revoked"])?.id).toBe("s2");
		expect(failingSource(undefined, [])).toBeUndefined();
	});

	it("reads a stored sync error, unknown codes as unreachable", () => {
		expect(sourceErrorOf(undefined)).toBeUndefined();
		expect(sourceErrorOf(null)).toBeUndefined();
		expect(sourceErrorOf("revoked")).toBe("revoked");
		expect(sourceErrorOf("rateLimited")).toBe("unreachable");
	});

	it("knows when no enabled source fills a section", () => {
		const source = { enabled: true, section: "triaged" as const };
		expect(sectionHasSource([source], "triaged")).toBe(true);
		expect(sectionHasSource([source], "new")).toBe(false);
		expect(sectionHasSource([{ ...source, enabled: false }], "triaged")).toBe(
			false,
		);
	});
});
