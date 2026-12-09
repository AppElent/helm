import { describe, expect, it } from "vitest";
import { CATALOG_TTL_MS, createCatalogCache } from "./catalog-cache.ts";

/** A fake fetcher that counts its calls and can be told to fail. */
function counting() {
	let calls = 0;
	let fail = false;
	return {
		get calls() {
			return calls;
		},
		failNext() {
			fail = true;
		},
		fetch: async () => {
			calls += 1;
			if (fail) {
				fail = false;
				throw new Error("providerUnreachable");
			}
			return `catalog ${calls}`;
		},
	};
}

function clock(start = 0) {
	let time = start;
	return {
		now: () => time,
		advance(ms: number) {
			time += ms;
		},
	};
}

describe("createCatalogCache", () => {
	it("reads a connection once within the TTL", async () => {
		const time = clock();
		const fake = counting();
		const cache = createCatalogCache<string>({ now: time.now });
		expect(await cache.read("c1", fake.fetch)).toBe("catalog 1");
		time.advance(CATALOG_TTL_MS - 1);
		expect(await cache.read("c1", fake.fetch)).toBe("catalog 1");
		expect(await cache.read("c1", fake.fetch)).toBe("catalog 1");
		expect(fake.calls).toBe(1);
	});

	it("shares one read in flight between two callers", async () => {
		const fake = counting();
		const cache = createCatalogCache<string>();
		const [a, b] = await Promise.all([
			cache.read("c1", fake.fetch),
			cache.read("c1", fake.fetch),
		]);
		expect(a).toBe("catalog 1");
		expect(b).toBe("catalog 1");
		expect(fake.calls).toBe(1);
	});

	it("reads again after the TTL", async () => {
		const time = clock();
		const fake = counting();
		const cache = createCatalogCache<string>({ now: time.now });
		await cache.read("c1", fake.fetch);
		time.advance(CATALOG_TTL_MS);
		expect(cache.peek("c1")).toBeUndefined();
		expect(await cache.read("c1", fake.fetch)).toBe("catalog 2");
		expect(fake.calls).toBe(2);
	});

	it("does not keep a failed read: the next call tries again", async () => {
		const fake = counting();
		const cache = createCatalogCache<string>();
		fake.failNext();
		await expect(cache.read("c1", fake.fetch)).rejects.toThrow(
			"providerUnreachable",
		);
		expect(await cache.read("c1", fake.fetch)).toBe("catalog 2");
		expect(await cache.read("c1", fake.fetch)).toBe("catalog 2");
		expect(fake.calls).toBe(2);
	});

	it("keeps each connection apart", async () => {
		const fake = counting();
		const cache = createCatalogCache<string>();
		await cache.read("c1", fake.fetch);
		expect(await cache.read("c2", fake.fetch)).toBe("catalog 2");
		expect(fake.calls).toBe(2);
	});

	it("peeks only at a loaded, fresh catalog", async () => {
		const time = clock();
		const cache = createCatalogCache<string>({ ttlMs: 1_000, now: time.now });
		let resolve: (value: string) => void = () => {};
		const read = cache.read("c1", () => new Promise((r) => (resolve = r)));
		expect(cache.peek("c1")).toBeUndefined();
		resolve("catalog");
		await read;
		expect(cache.peek("c1")).toBe("catalog");
		time.advance(1_000);
		expect(cache.peek("c1")).toBeUndefined();
	});

	it("is per instance: a new session starts empty", async () => {
		const fake = counting();
		await createCatalogCache<string>().read("c1", fake.fetch);
		await createCatalogCache<string>().read("c1", fake.fetch);
		expect(fake.calls).toBe(2);
	});
});
