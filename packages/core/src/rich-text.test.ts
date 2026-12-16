import { describe, expect, it } from "vitest";
import {
	extractVisualPreviews,
	leadSummary,
	parseInline,
	parseRichBlocks,
} from "./rich-text.ts";

describe("rich-text", () => {
	it("parses inline bold, code, and safe http(s) links without interpreting HTML", () => {
		expect(
			parseInline(
				"**Advies: mergen.** Zie [PR #63](https://github.com/AppElent/helm/pull/63) en `pnpm verify`.",
			),
		).toEqual([
			{ type: "bold", text: "Advies: mergen." },
			{ type: "text", text: " Zie " },
			{
				type: "link",
				label: "PR #63",
				url: "https://github.com/AppElent/helm/pull/63",
			},
			{ type: "text", text: " en " },
			{ type: "code", text: "pnpm verify" },
			{ type: "text", text: "." },
		]);
		expect(parseInline("[bad](javascript:alert(1))")).toEqual([
			{ type: "text", text: "[bad](javascript:alert(1))" },
		]);
	});

	it("parses headings, safe images, steps, bullets and paragraphs", () => {
		expect(
			parseRichBlocks(
				"## Scherm\n![Startscherm](https://example.com/screen.png)\n![bad](javascript:alert(1))\n- punt\n1. Stap `x`",
			),
		).toEqual([
			{ type: "heading", level: 2, text: "Scherm" },
			{
				type: "image",
				alt: "Startscherm",
				url: "https://example.com/screen.png",
			},
			{ type: "text", text: "![bad](javascript:alert(1))" },
			{ type: "bullets", items: ["punt"] },
			{ type: "steps", items: ["Stap `x`"] },
		]);
	});

	it("extracts image and design previews without duplicates and preserves empty fallback labels", () => {
		const previews = extractVisualPreviews({
			kind: "design",
			details:
				"Nieuwe kaart:\n![iPhone licht](https://example.com/iphone.png)\n![iPhone licht](https://example.com/iphone.png)\n![](https://example.com/no-alt.png)",
			links: [
				{ label: "Donker", url: "https://example.com/dark.webp" },
				{
					label: "Ontwerp in Claude",
					url: "https://claude.ai/artifact/abc123",
				},
			],
			refs: [{ kind: "design", url: "https://example.com/spec.html" }],
		});
		expect(previews.images).toEqual([
			{ alt: "iPhone licht", url: "https://example.com/iphone.png" },
			{ alt: "", url: "https://example.com/no-alt.png" },
			{ alt: "Donker", url: "https://example.com/dark.webp" },
		]);
		expect(previews.designLinks).toEqual([
			{ label: "", url: "https://example.com/spec.html" },
			{
				label: "Ontwerp in Claude",
				url: "https://claude.ai/artifact/abc123",
			},
		]);
	});

	it("falls back to the first readable paragraph of details when summary is absent", () => {
		expect(leadSummary("Eigen samenvatting", "Details tekst", "merge")).toEqual(
			{ text: "Eigen samenvatting", fromDetails: false },
		);
		expect(
			leadSummary(
				undefined,
				"![img](https://example.com/a.png)\n**Advies: mergen.** De fix herstelt opstarten.\n\nTweede alinea.",
				"merge",
			),
		).toEqual({
			text: "**Advies: mergen.** De fix herstelt opstarten.\n\nTweede alinea.",
			fromDetails: true,
		});
		expect(leadSummary(undefined, "1. Doe dit", "hands")).toBeUndefined();
	});
});
