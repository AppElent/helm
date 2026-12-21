/**
 * How long Triaged reuses a connection's catalog (`sources.options`) before
 * it reads it again (APP-1328). One read pages through every project, label
 * and project team in Linear, so a repeat visit should not pay for it again.
 */
export const CATALOG_TTL_MS = 10 * 60_000;

export type CatalogCache<T> = {
	/**
	 * The catalog for `key`: the cached one while it is younger than the TTL,
	 * the read in flight when there is one, else a new read through `fetch`.
	 * A failed read is dropped, so the next call tries again.
	 */
	read(key: string, fetch: () => Promise<T>): Promise<T>;
	/** A catalog already loaded and still fresh, without reading. */
	peek(key: string): T | undefined;
};

type Entry<T> =
	| { state: "loading"; promise: Promise<T> }
	| { state: "loaded"; promise: Promise<T>; value: T; expiresAt: number };

/**
 * A per-session cache of source catalogs, keyed by connection id. Each app
 * holds one per signed-in session in its data provider, so another account
 * never sees it. The TTL counts from when a read finished.
 */
export function createCatalogCache<T>({
	ttlMs = CATALOG_TTL_MS,
	now = Date.now,
}: {
	ttlMs?: number;
	now?: () => number;
} = {}): CatalogCache<T> {
	const entries = new Map<string, Entry<T>>();

	const fresh = (key: string): Entry<T> | undefined => {
		const entry = entries.get(key);
		if (entry?.state === "loaded" && now() >= entry.expiresAt) {
			entries.delete(key);
			return undefined;
		}
		return entry;
	};

	return {
		read(key, fetch) {
			const cached = fresh(key);
			if (cached) return cached.promise;
			const promise = fetch().then(
				(value) => {
					if (entries.get(key)?.promise === promise)
						entries.set(key, {
							state: "loaded",
							promise,
							value,
							expiresAt: now() + ttlMs,
						});
					return value;
				},
				(error: unknown) => {
					if (entries.get(key)?.promise === promise) entries.delete(key);
					throw error;
				},
			);
			entries.set(key, { state: "loading", promise });
			return promise;
		},
		peek(key) {
			const entry = fresh(key);
			return entry?.state === "loaded" ? entry.value : undefined;
		},
	};
}
