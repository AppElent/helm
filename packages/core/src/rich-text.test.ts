import { describe, expect, it } from "vitest";
import {
	extractVisualPreviews,
	imageIndex,
	itemImages,
	leadSummary,
	parseInline,
	parseRichBlocks,
	planDetails,
	stepImage,
	stepParts,
} from "./rich-text.ts";

describe("rich-text", () => {
	it("keeps inline Unicode links that expand past the storage limit", () => {
		const url = "https://a.com/" + "€".repeat(240);
		expect(parseInline(`[link](${url})`)).toEqual([
			{
				type: "link",
				label: "link",
				url: "https://a.com/" + "%E2%82%AC".repeat(240),
			},
		]);
	});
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

	it("keeps a fenced code block's lines and indentation as one code block", () => {
		expect(
			parseRichBlocks("Zo:\n```ts\n    return [\n\t1,\n  ];\n}\n```\n- daarna"),
		).toEqual([
			{ type: "text", text: "Zo:" },
			{ type: "code", text: "    return [\n\t1,\n  ];\n}" },
			{ type: "bullets", items: ["daarna"] },
		]);
	});

	it("never reads a code block's lines as headings, steps, bullets or images", () => {
		expect(
			parseRichBlocks(
				"~~~\n## kop\n1. stap\n- punt\n![x](https://example.com/x.png)\n```\n~~~",
			),
		).toEqual([
			{
				type: "code",
				text: "## kop\n1. stap\n- punt\n![x](https://example.com/x.png)\n```",
			},
		]);
	});

	it("strips only the fence's own indent and blank edges, and runs an unclosed fence to the end", () => {
		expect(
			parseRichBlocks(
				"1. Stap\n   ```\n\n   a\n     b\n c\n\n   ```\n````\nopen\n```",
			),
		).toEqual([
			{ type: "steps", items: ["Stap"] },
			{ type: "code", text: "a\n  b\nc" },
			{ type: "code", text: "open\n```" },
		]);
		expect(parseRichBlocks("```\n\n```")).toEqual([]);
		expect(parseRichBlocks("```not `a` fence\ntekst")).toEqual([
			{ type: "text", text: "```not `a` fence" },
			{ type: "text", text: "tekst" },
		]);
	});

	it("reads four spaces before a fence as text, not as an opening or closing fence", () => {
		expect(parseRichBlocks("    ```\ntekst")).toEqual([
			{ type: "text", text: "```" },
			{ type: "text", text: "tekst" },
		]);
		expect(parseRichBlocks("```\na\n    ```\n```")).toEqual([
			{ type: "code", text: "a\n    ```" },
		]);
	});

	it("stores a plan with its headings as Helm reads them and its code fences whole", () => {
		const plan = planDetails(
			"# Plan\r\n\r\n#### Detail\n```ts\n# not a heading\n  if (x) {\n    y();\n  }\n```",
		);
		expect(plan).toBe(
			"## Plan\n\n### Detail\n```ts\n# not a heading\n  if (x) {\n    y();\n  }\n```",
		);
		expect(parseRichBlocks(plan)).toEqual([
			{ type: "heading", level: 2, text: "Plan" },
			{ type: "heading", level: 3, text: "Detail" },
			{
				type: "code",
				text: "# not a heading\n  if (x) {\n    y();\n  }",
			},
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

	it("never cuts a generated summary inside a code span (APP-1995)", () => {
		const command = `\`pnpm exec convex run migrations:backfill --batch 50\``;
		const lead = leadSummary(
			undefined,
			`${"x".repeat(400)} ${command}`,
			"merge",
		);
		expect(lead?.text).toBe(`${"x".repeat(400)}…`);
		// A stray backtick in an earlier paragraph does not move the cut.
		const kept = leadSummary(
			undefined,
			`Een losse \` hier.\n\nDraai ${command} ${"y".repeat(400)}`,
			"merge",
		);
		expect(kept?.text).toContain(command);
		// A long bold opening is cut, not dropped.
		const bold = leadSummary(
			undefined,
			`**${"Review the migration before approval. ".repeat(12)}**`,
			"merge",
		);
		expect(bold?.text.length).toBeGreaterThan(300);
	});

	describe("step values (APP-1941)", () => {
		// The Spotify item of 21 Dec 2026, as the poster wrote it.
		const spotify = [
			"1. Open de Spotify developer dashboard en klik **Create app**: naam `Arcade Club content`, redirect URI `http://127.0.0.1:8888/callback`, vink **Web API** aan.",
			"2. Run `pnpm infisical secrets set spotify-client-secret --env=dev --path=/arcade-club` en plak het secret.",
			"3. Zet in Infisical, omgeving dev, map /arcade-club het secret `spotify-client-id` met de Client ID.",
		].join("\n");

		it("keeps two short values at their place in the sentence, in order", () => {
			const [first] = parseRichBlocks(spotify);
			if (first?.type !== "steps") throw Error("expected steps");
			expect(stepParts(first.items[0] ?? "")).toEqual([
				{
					type: "line",
					spans: [
						{
							type: "text",
							text: "Open de Spotify developer dashboard en klik ",
						},
						{ type: "bold", text: "Create app" },
						{ type: "text", text: ": naam " },
						{ type: "code", text: "Arcade Club content" },
						{ type: "text", text: ", redirect URI " },
						{ type: "code", text: "http://127.0.0.1:8888/callback" },
						{ type: "text", text: ", vink " },
						{ type: "bold", text: "Web API" },
						{ type: "text", text: " aan." },
					],
				},
			]);
		});

		it("gives a long value its own copy block where the sentence names it", () => {
			const [first] = parseRichBlocks(spotify);
			if (first?.type !== "steps") throw Error("expected steps");
			expect(stepParts(first.items[1] ?? "")).toEqual([
				{ type: "line", spans: [{ type: "text", text: "Run" }] },
				{
					type: "copy",
					text: "pnpm infisical secrets set spotify-client-secret --env=dev --path=/arcade-club",
				},
				{
					type: "line",
					spans: [{ type: "text", text: "en plak het secret." }],
				},
			]);
		});

		it("drops what is left of a sentence that is only punctuation", () => {
			expect(
				stepParts("Run: `pnpm builds build helm preview-internal ios`."),
			).toEqual([
				{ type: "line", spans: [{ type: "text", text: "Run:" }] },
				{ type: "copy", text: "pnpm builds build helm preview-internal ios" },
			]);
		});

		it("starts the line after a copy row without its leading comma", () => {
			expect(
				stepParts(
					"Zet `A` op `https://example.com/a/very/long/path/that/is/long`, daarna herstart.",
				).at(-1),
			).toEqual({
				type: "line",
				spans: [{ type: "text", text: "daarna herstart." }],
			});
		});

		it("numbers steps that resume after a code block from their own number", () => {
			expect(
				parseRichBlocks("1. Open\n```\na\nb\n```\n2. Plak").map(
					(block) => block.type === "steps" && block,
				),
			).toEqual([
				{ type: "steps", items: ["Open"] },
				false,
				{ type: "steps", items: ["Plak"], start: 2 },
			]);
		});
	});
});

describe("stepParts with keepSeparators (APP-1995)", () => {
	it("keeps the && between two long commands", () => {
		const a = "pnpm exec convex run migrations:backfill --batch 50";
		const b = "pnpm exec convex run migrations:checkUsage --verbose";
		expect(
			stepParts(`\`${a}\` && \`${b}\`, daarna klaar.`, {
				keepSeparators: true,
			}),
		).toEqual([
			{ type: "copy", text: a },
			{ type: "line", spans: [{ type: "text", text: "&&" }] },
			{ type: "copy", text: b },
			{ type: "line", spans: [{ type: "text", text: ", daarna klaar." }] },
		]);
	});

	it("keeps a separator or suffix after a copy row (APP-2013)", () => {
		const value = "https://patient-shrimp-973.eu-west-1.convex.cloud";
		const line = (text: string) =>
			stepParts(text, { keepSeparators: true }).at(-1);
		expect(line(`Vergelijk \`${value}\` != leeg.`)).toEqual({
			type: "line",
			spans: [{ type: "text", text: "!= leeg." }],
		});
		expect(line(`Open \`${value}\`:443 eerst.`)).toEqual({
			type: "line",
			spans: [{ type: "text", text: ":443 eerst." }],
		});
		expect(line(`(zie \`${value}\`) voor de lookup.`)).toEqual({
			type: "line",
			spans: [{ type: "text", text: ") voor de lookup." }],
		});
	});

	it("keeps an operator of only punctuation between two copy rows (APP-2013)", () => {
		const a = "profile.preferences.notificationEmail";
		const b = "organization.settings.defaultEmail";
		expect(
			stepParts(`\`${a}\` ?? \`${b}\`.`, { keepSeparators: true }),
		).toEqual([
			{ type: "copy", text: a },
			{ type: "line", spans: [{ type: "text", text: "??" }] },
			{ type: "copy", text: b },
		]);
	});

	it("drops the closing punctuation after a copy row (APP-2013)", () => {
		const value = "by_group_and_pinned_and_deletedAt_and_updatedAt";
		expect(
			stepParts(`Bestaande data blijft in \`${value}\`.`, {
				keepSeparators: true,
			}),
		).toEqual([
			{
				type: "line",
				spans: [{ type: "text", text: "Bestaande data blijft in" }],
			},
			{ type: "copy", text: value },
		]);
	});
});

describe("image viewer order (APP-1836)", () => {
	const item = {
		details:
			"Voor:\n![Voor](https://github.com/user-attachments/assets/a)\nNa:\n![Na](https://github.com/user-attachments/assets/b)\n![Voor nogmaals](https://github.com/user-attachments/assets/a)",
		links: [
			{ label: "Dark", url: "https://example.com/dark.png" },
			{ label: "Na", url: "https://github.com/user-attachments/assets/b" },
			{ label: "PR", url: "https://github.com/AppElent/helm/pull/1" },
		],
	};

	it("lists inline images, then image links, without duplicates", () => {
		expect(itemImages(item).map((image) => image.url)).toEqual([
			"https://github.com/user-attachments/assets/a",
			"https://github.com/user-attachments/assets/b",
			"https://example.com/dark.png",
		]);
	});

	it("is the same list the previews show", () => {
		expect(itemImages(item)).toEqual(extractVisualPreviews(item).images);
	});

	it("has no images for an item without them", () => {
		expect(itemImages({ details: "Alleen tekst" })).toEqual([]);
	});

	it("opens at the clicked image, or the first for an unknown one", () => {
		const images = itemImages(item);
		expect(imageIndex(images, "https://example.com/dark.png")).toBe(2);
		expect(imageIndex(images, "https://example.com/other.png")).toBe(0);
	});

	it("moves between images and stops at both ends", () => {
		expect(stepImage(0, 1, 3)).toBe(1);
		expect(stepImage(1, -1, 3)).toBe(0);
		expect(stepImage(0, -1, 3)).toBe(0);
		expect(stepImage(2, 1, 3)).toBe(2);
		expect(stepImage(0, 1, 1)).toBe(0);
		expect(stepImage(0, 1, 0)).toBe(0);
	});
});
