import type { Item } from "@helm/core/items";
import { describe, expect, it } from "vitest";
import { visibleInNow } from "./visible-items";

const base: Item = {
	id: "a",
	displayId: "APP-1",
	section: "merge",
	kind: "merge",
	title: "A",
	options: [{ label: "Mergen" }],
	refs: [],
	blocksWork: false,
	status: "open",
	createdAt: 0,
	origin: { type: "mcp", client: "T3" },
};

describe("visibleInNow", () => {
	const items: Item[] = [
		base,
		{ ...base, id: "b", section: "test" },
		{ ...base, id: "c", status: "answered" },
		{
			...base,
			id: "d",
			origin: { type: "pull", provider: "Linear" },
			section: "triaged",
		},
		{ ...base, id: "e", section: "triaged", uncertainty: "geen app" },
	];

	it("keeps open items and unsure triage", () => {
		expect(visibleInNow(items, [], new Set()).map((item) => item.id)).toEqual([
			"a",
			"e",
		]);
	});

	it("separates actions and respects Later and hidden sections", () => {
		expect(
			visibleInNow(items, [], new Set(), "actions").map((item) => item.id),
		).toEqual(["b"]);
		expect(visibleInNow(items, ["test"], new Set(), "actions")).toEqual([]);
		expect(visibleInNow(items, [], new Set(["b"]), "actions")).toEqual([]);
	});
	it("drops hidden sections and rows set to Later", () => {
		expect(
			visibleInNow(items, ["test"], new Set(["a"])).map((item) => item.id),
		).toEqual(["e"]);
	});
});
