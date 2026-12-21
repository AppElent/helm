import { describe, expect, it } from "vitest";
import { promptPreview } from "./model";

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
