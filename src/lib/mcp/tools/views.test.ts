import { describe, expect, it } from "vitest";
import type { ViewItem } from "../views/types";
import { itemCardText } from "./views";

const item = (issues?: ViewItem["issues"]): ViewItem => ({
	id: "k57abcdef123456",
	issues,
	section: "choice",
	kind: "choice",
	status: "open",
	title: "Pick a name",
	options: [{ label: "Helm" }],
	refs: [],
	links: [],
	blocksWork: false,
	waitingSince: 0,
	updatedAt: 0,
	appOnly: false,
});

// APP-2003: the text fallback names the issues as rows do, never the item id.
describe("itemCardText", () => {
	const head = (issues?: ViewItem["issues"]) =>
		itemCardText({ item: item(issues), locale: "en" }, "https://h/i/x").split(
			"\n",
		)[0];

	it("leaves the id out when the item has no issue", () => {
		expect(head()).toBe("Pick a name (Decisions)");
	});

	it("shows one issue, or the first and how many more", () => {
		expect(head({ first: "APP-1", more: 0 })).toBe(
			"Pick a name (Decisions · APP-1)",
		);
		expect(head({ first: "APP-1", more: 2 })).toBe(
			"Pick a name (Decisions · APP-1 +2)",
		);
	});
});
