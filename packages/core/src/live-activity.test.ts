import { describe, expect, it } from "vitest";
import type { Item } from "./items.ts";
import { liveActivityProps } from "./live-activity.ts";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 10, 30, 12, 0);

function item(id: string, overrides: Partial<Item>): Item {
	return {
		id,
		displayId: id,
		section: "choice",
		kind: "choice",
		title: `Title ${id}`,
		options: [],
		refs: [],
		blocksWork: false,
		status: "open",
		createdAt: NOW - HOUR,
		version: 1,
		origin: { type: "mcp", client: "OpenBot" },
		...overrides,
	};
}

describe("liveActivityProps", () => {
	it("ends when nothing waits", () => {
		expect(liveActivityProps([], NOW, "nl")).toBeNull();
		expect(
			liveActivityProps([item("a", { status: "answered" })], NOW, "nl"),
		).toBeNull();
	});

	it("shows the count, the oldest item and the top four sections", () => {
		const items = [
			item("old", {
				section: "merge",
				app: "Gather",
				createdAt: NOW - 26 * HOUR,
				title: "Merge PR 12",
			}),
			item("next", {
				section: "merge",
				createdAt: NOW - 2 * HOUR,
				title: "Volgende",
			}),
			item("c", { section: "test" }),
			item("d", { section: "hands" }),
			item("e", { section: "feedback" }),
			item("f", { section: "release" }),
			item("g", { section: "release" }),
			item("t", {
				section: "triaged",
				origin: { type: "pull", provider: "Linear" },
			}),
		];
		const props = liveActivityProps(items, NOW, "nl");
		expect(props).toMatchObject({
			count: 7,
			waiting: "7 wachten",
			waitingOnYou: "7 wachten op jou",
			oldestAge: "26u",
			oldestLabel: "oudste 26u",
			oldestTitle: "Merge PR 12",
			oldestLine: "Mergen · oudste, wacht",
			expandedLine: "Mergen · Gather · daarna Volgende",
			more: "+1",
			openLabel: "Open in Helm",
			url: "helm://item/old",
		});
		expect(props?.sections).toEqual([
			{ symbol: "arrow.triangle.merge", count: 2 },
			{ symbol: "arrow.up.to.line", count: 2 },
			{ symbol: "text.bubble", count: 1 },
			{ symbol: "flask", count: 1 },
		]);
	});

	it("leaves out sections hidden from Nu", () => {
		const items = [
			item("a", { section: "test", createdAt: NOW - 2 * HOUR }),
			item("b", { createdAt: NOW - HOUR }),
		];
		const props = liveActivityProps(items, NOW, "nl", ["test"]);
		expect(props?.url).toBe("helm://item/b");
		expect(liveActivityProps(items, NOW, "nl", ["test", "choice"])).toBeNull();
	});

	it("speaks English", () => {
		const props = liveActivityProps(
			[item("a", { createdAt: NOW - 3 * 24 * HOUR })],
			NOW,
			"en",
		);
		expect(props?.waiting).toBe("1 waiting");
		expect(props?.oldestAge).toBe("3d");
		expect(props?.expandedLine).toBe("Decisions");
		expect(props?.more).toBe("");
	});
});
