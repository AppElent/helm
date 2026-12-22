import { describe, expect, it } from "vitest";
import { promptPreview, waitLabel } from "./model";

describe("promptPreview", () => {
	it("shows a permission's first command line", () => {
		expect(
			promptPreview({
				kind: "permission",
				details: "\n  pnpm verify && \\\n  pnpm build\n",
			}),
		).toBe("pnpm verify && \\");
	});

	it("shows a plan's first line without its Markdown marks", () => {
		expect(
			promptPreview({
				kind: "plan",
				details: "\n# **Plan:** move `items` to core\n\n1. Step one",
			}),
		).toBe("Plan: move items to core");
		expect(promptPreview({ kind: "plan", details: "- Remove the flag" })).toBe(
			"Remove the flag",
		);
	});

	it("prefers prose over a plan's code, and shows code when that is all", () => {
		expect(
			promptPreview({
				kind: "plan",
				details: "```ts\nconst a = 1;\n```\nThen *ship* [it](https://x.y)",
			}),
		).toBe("Then ship it");
		expect(
			promptPreview({ kind: "plan", details: "```ts\nconst a = 1;\n```" }),
		).toBe("const a = 1;");
	});

	it("reads tilde and longer fences as code, as the stored plan keeps them (APP-1899)", () => {
		expect(
			promptPreview({ kind: "plan", details: "~~~md\n```\n# x\n~~~\nDo it" }),
		).toBe("Do it");
		expect(
			promptPreview({ kind: "plan", details: "````\n```\nconst a = 1;\n````" }),
		).toBe("```");
	});

	it("keeps underscores inside words", () => {
		expect(
			promptPreview({ kind: "plan", details: "Rename snake_case_name" }),
		).toBe("Rename snake_case_name");
	});

	it("is undefined for other kinds and empty prompts", () => {
		expect(promptPreview({ kind: "merge", details: "x" })).toBeUndefined();
		expect(promptPreview({ kind: "plan", details: "  \n" })).toBeUndefined();
		expect(promptPreview({ kind: "permission" })).toBeUndefined();
	});
});

describe("waitLabel (APP-1973)", () => {
	const NOW = Date.UTC(2026, 11, 22, 12);
	const MIN = 60_000;
	const HOUR = 60 * MIN;
	it("steps from under a minute to minutes, hours and days", () => {
		expect(waitLabel(NOW, NOW, "nl")).toBe("<1 min");
		expect(waitLabel(NOW - 59 * 1000, NOW, "en")).toBe("<1 min");
		expect(waitLabel(NOW - 3 * MIN, NOW, "nl")).toBe("3 min");
		expect(waitLabel(NOW - 59 * MIN, NOW, "en")).toBe("59 min");
		expect(waitLabel(NOW - HOUR, NOW, "nl")).toBe("1u");
		expect(waitLabel(NOW - 47 * HOUR, NOW, "en")).toBe("47h");
		expect(waitLabel(NOW - 48 * HOUR, NOW, "nl")).toBe("2d");
	});
});
