import { describe, expect, it } from "vitest";
import { sectionHasSource, sourceErrorOf } from "./sources.ts";

describe("sources", () => {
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
