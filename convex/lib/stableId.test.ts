import { describe, expect, it } from "vitest";
import { deliveryCommentId, stableUuidV4 } from "./stableId";

const DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const UUID_V4 =
	/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("stableUuidV4", () => {
	it("produces a deterministic UUID v4-formatted id for a name and namespace", async () => {
		const id = await stableUuidV4("www.example.com", DNS);
		expect(id).toBe("5c146b14-3c52-4afd-938a-375d0df1fbf6");
		expect(id).toMatch(UUID_V4);
		expect(await stableUuidV4("www.example.com", DNS)).toBe(id);
	});

	it("gives different ids for different names or namespaces", async () => {
		const a = await stableUuidV4("www.example.com", DNS);
		expect(await stableUuidV4("python.org", DNS)).not.toBe(a);
		expect(
			await stableUuidV4(
				"www.example.com",
				"6ba7b811-9dad-11d1-80b4-00c04fd430c8",
			),
		).not.toBe(a);
	});

	it("refuses a namespace that is not a UUID", async () => {
		await expect(stableUuidV4("x", "not-a-uuid")).rejects.toThrow("Not a UUID");
	});
});

describe("deliveryCommentId", () => {
	it("gives every attempt of one delivery the same UUID v4-formatted id", async () => {
		const first = await deliveryCommentId("k57abc");
		expect(first).toBe("81fd8989-33f5-46f8-b1f4-b49c0b3246e2");
		expect(await deliveryCommentId("k57abc")).toBe(first);
		expect(first).toMatch(UUID_V4);
	});

	it("gives different deliveries different ids", async () => {
		expect(await deliveryCommentId("k57abc")).not.toBe(
			await deliveryCommentId("k57abd"),
		);
	});
});
