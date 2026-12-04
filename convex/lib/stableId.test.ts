import { describe, expect, it } from "vitest";
import { deliveryCommentId, uuidV5 } from "./stableId";

const DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

describe("uuidV5", () => {
	it("matches the RFC's name-based UUIDs", async () => {
		expect(await uuidV5("www.example.com", DNS)).toBe(
			"2ed6657d-e927-568b-95e1-2665a8aea6a2",
		);
		expect(await uuidV5("python.org", DNS)).toBe(
			"886313e1-3b8a-5372-9b90-0c9aee199e5d",
		);
	});

	it("refuses a namespace that is not a UUID", async () => {
		await expect(uuidV5("x", "not-a-uuid")).rejects.toThrow("Not a UUID");
	});
});

describe("deliveryCommentId", () => {
	it("gives every attempt of one delivery the same version 5 UUID", async () => {
		const first = await deliveryCommentId("k57abc");
		expect(await deliveryCommentId("k57abc")).toBe(first);
		expect(first).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
	});

	it("gives different deliveries different ids", async () => {
		expect(await deliveryCommentId("k57abc")).not.toBe(
			await deliveryCommentId("k57abd"),
		);
	});
});
