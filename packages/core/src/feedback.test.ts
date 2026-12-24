import { describe, expect, it } from "vitest";
import { createFeedbackTagger, feedbackTags, itemIdFromPath } from "./feedback";

describe("itemIdFromPath", () => {
	it("reads the item id from web and iPhone paths", () => {
		expect(itemIdFromPath("/i/abc123")).toBe("abc123");
		expect(itemIdFromPath("/item/abc123")).toBe("abc123");
		expect(itemIdFromPath("/i/abc123?from=actions")).toBe("abc123");
	});

	it("finds none elsewhere", () => {
		expect(itemIdFromPath("/")).toBeUndefined();
		expect(itemIdFromPath("/instellingen")).toBeUndefined();
		expect(itemIdFromPath("/sectie/actions")).toBeUndefined();
	});
});

describe("feedbackTags", () => {
	it("carries the kind, entry, route and item", () => {
		expect(
			feedbackTags({
				kind: "improvement",
				entry: "item",
				route: "/i/abc?from=now#x",
				itemId: "abc",
			}),
		).toEqual({
			feedback_kind: "improvement",
			feedback_entry: "item",
			route: "/i/abc",
			item_id: "abc",
		});
	});

	it("leaves out what it does not know", () => {
		expect(feedbackTags({ kind: "problem", entry: "shake" })).toEqual({
			feedback_kind: "problem",
			feedback_entry: "shake",
		});
	});
});

describe("createFeedbackTagger", () => {
	it("tags the next feedback event once, keeping its own tags", () => {
		const tagger = createFeedbackTagger();
		tagger.set({ kind: "improvement", entry: "menu", route: "/" });
		const event = tagger.process({
			type: "feedback",
			tags: { app: "helm-web" },
		});
		expect(event.tags).toEqual({
			app: "helm-web",
			feedback_kind: "improvement",
			feedback_entry: "menu",
			route: "/",
		});
		expect(tagger.process({ type: "feedback" }).tags).toBeUndefined();
	});

	it("never tags other events or keeps the context for them", () => {
		const tagger = createFeedbackTagger();
		tagger.set({ kind: "problem", entry: "settings" });
		expect(tagger.process({ type: undefined }).tags).toBeUndefined();
		expect(tagger.process({ type: "transaction" }).tags).toBeUndefined();
		expect(tagger.process({ type: "feedback" }).tags).toMatchObject({
			feedback_kind: "problem",
		});
	});

	it("falls back when a form opened without a choice, or after a cancel", () => {
		const tagger = createFeedbackTagger({ kind: "problem", entry: "shake" });
		tagger.set({ kind: "improvement", entry: "item" });
		tagger.clear();
		expect(tagger.process({ type: "feedback" }).tags).toEqual({
			feedback_kind: "problem",
			feedback_entry: "shake",
		});
	});
});
