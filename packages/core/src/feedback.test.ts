import { describe, expect, it } from "vitest";
import {
	createFeedbackTagger,
	feedbackRoute,
	feedbackTags,
	itemIdFromPath,
	safeItemId,
} from "./feedback";

describe("itemIdFromPath", () => {
	it("reads the item id from web and iPhone paths", () => {
		expect(itemIdFromPath("/i/abc123")).toBe("abc123");
		expect(itemIdFromPath("/item/app-343")).toBe("app-343");
		expect(itemIdFromPath("/i/abc123?from=actions")).toBe("abc123");
	});

	it("finds none elsewhere", () => {
		expect(itemIdFromPath("/")).toBeUndefined();
		expect(itemIdFromPath("/instellingen")).toBeUndefined();
		expect(itemIdFromPath("/sectie/actions")).toBeUndefined();
	});

	it("never takes an email or other text for an item id", () => {
		expect(itemIdFromPath("/i/alice@example.com")).toBeUndefined();
		expect(itemIdFromPath("/i/alice%40example.com")).toBeUndefined();
		expect(itemIdFromPath("/i/%E0%A4%A")).toBeUndefined();
		expect(safeItemId("ghp_abcdefghijklmnop")).toBeUndefined();
		expect(safeItemId("a".repeat(65))).toBeUndefined();
	});
});

describe("feedbackRoute", () => {
	it("keeps the template without layout segments, query or hash", () => {
		expect(feedbackRoute("/_app/i/$itemId")).toBe("/i/$itemId");
		expect(feedbackRoute("/(app)/item/[id]")).toBe("/item/[id]");
		expect(feedbackRoute("/_app/")).toBe("/");
		expect(feedbackRoute("/instellingen?tab=account#x")).toBe("/instellingen");
	});

	it("filters an email, plain or encoded", () => {
		expect(feedbackRoute("/i/alice@example.com")).toBe("/i/[Filtered]");
		expect(feedbackRoute("/i/alice%40example.com")).toBe("/i/[Filtered]");
	});
});

describe("feedbackTags", () => {
	it("carries the kind, entry, route and item", () => {
		expect(
			feedbackTags({
				kind: "improvement",
				entry: "item",
				route: "/_app/i/$itemId",
				itemId: "abc",
			}),
		).toEqual({
			feedback_kind: "improvement",
			feedback_entry: "item",
			route: "/i/$itemId",
			item_id: "abc",
		});
	});

	it("leaves out what it does not know, or cannot trust", () => {
		expect(
			feedbackTags({ kind: "problem", entry: "shake", itemId: "bob@x.nl" }),
		).toEqual({ feedback_kind: "problem", feedback_entry: "shake" });
	});
});

describe("createFeedbackTagger", () => {
	it("tags feedback events while a report is open, keeping their own tags", () => {
		const tagger = createFeedbackTagger();
		tagger.set({ kind: "improvement", entry: "menu", route: "/" });
		const event: { tags?: Record<string, unknown> } = {
			tags: { app: "helm-web" },
		};
		tagger.tag(event);
		expect(event.tags).toEqual({
			app: "helm-web",
			feedback_kind: "improvement",
			feedback_entry: "menu",
			route: "/",
		});
	});

	it("keeps the context for a retry until the form closes", () => {
		const tagger = createFeedbackTagger();
		tagger.set({ kind: "problem", entry: "settings" });
		const failed: { tags?: Record<string, unknown> } = {};
		const retry: { tags?: Record<string, unknown> } = {};
		tagger.tag(failed);
		tagger.tag(retry);
		expect(retry.tags).toMatchObject({ feedback_kind: "problem" });
		tagger.clear();
		const later: { tags?: Record<string, unknown> } = {};
		tagger.tag(later);
		expect(later.tags).toBeUndefined();
	});
});
