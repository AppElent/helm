import { describe, expect, it, vi } from "vitest";
import live from "./__fixtures__/whats-new-feed.json";
import {
	fetchWhatsNewFeed,
	listedReleases,
	parseWhatsNewFeed,
	releaseToAnnounce,
	runningRelease,
	seenReleaseKey,
	WHATS_NEW_FEED_URL,
	type WhatsNewFeed,
	whatsNewDate,
} from "./whats-new";

const text = (s: string) => ({ nl: `${s} (nl)`, en: s });
const page = (id: string) => text(`https://appelent.nl/x#${id}`);

function rawRelease(
	id: string,
	over: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		id,
		version: id.startsWith("web-") ? null : id,
		stage: "store",
		unreleased: false,
		date: "2026-12-01",
		page: page(id),
		updates: [{ date: "2026-12-01", new: [], fixed: [text(`fix ${id}`)] }],
		...over,
	};
}

function feedOf(...releases: unknown[]): WhatsNewFeed {
	const feed = parseWhatsNewFeed({
		schemaVersion: 1,
		app: "helm",
		name: "Helm",
		page: text("https://appelent.nl/apps/helm/whats-new"),
		releases,
	});
	if (!feed) throw new Error("fixture did not parse");
	return feed;
}

describe("parseWhatsNewFeed", () => {
	it("reads a schema-1 feed (the fixture)", () => {
		const feed = parseWhatsNewFeed(live);
		expect(feed?.releases.map((r) => r.id)).toEqual(["1.1.0", "1.0.0"]);
		const first = feed?.releases[0];
		expect(first).toMatchObject({
			version: "1.1.0",
			stage: "web",
			unreleased: true,
		});
		const shot = first?.updates[0]?.new[0]?.screenshots[0];
		expect(shot?.width).toBeGreaterThan(0);
		expect(shot?.height).toBeGreaterThan(0);
		expect(shot?.alt.nl).toBeTruthy();
		expect(shot?.alt.en).toBeTruthy();
	});

	it("reads nothing from another schema version", () => {
		expect(parseWhatsNewFeed({ ...live, schemaVersion: 2 })).toBeNull();
		expect(parseWhatsNewFeed({ ...live, schemaVersion: undefined })).toBeNull();
	});

	it("reads nothing that is not Helm's feed", () => {
		expect(parseWhatsNewFeed({ ...live, app: "gather" })).toBeNull();
		expect(parseWhatsNewFeed(null)).toBeNull();
		expect(parseWhatsNewFeed("[]")).toBeNull();
		expect(parseWhatsNewFeed({ ...live, page: "x" })).toBeNull();
	});

	it("leaves out releases and entries that do not parse, keeping the rest", () => {
		const feed = feedOf(
			rawRelease("1.2.0", { stage: "beta" }),
			rawRelease("1.1.0", {
				updates: [
					{
						date: "2026-12-01",
						new: [
							{
								title: text("ok"),
								body: text("body"),
								screenshots: [
									{
										url: "https://a/x.webp",
										width: 10,
										height: 20,
										alt: text("a"),
									},
									{ url: "https://a/y.webp", alt: text("no size") },
									{
										url: "http://a/z.webp",
										width: 1,
										height: 1,
										alt: text("http"),
									},
									{
										url: "https://a/w.webp",
										width: 0,
										height: 5,
										alt: text("zero"),
									},
								],
							},
							{ title: "only en", body: text("b") },
						],
						fixed: [text("fixed"), { en: "no nl" }],
					},
					{ date: "1 dec", fixed: [text("bad date")] },
				],
			}),
			rawRelease("1.0.0", { updates: [] }),
			"not a release",
		);
		expect(feed.releases.map((r) => r.id)).toEqual(["1.1.0"]);
		const [only] = feed.releases[0]?.updates ?? [];
		expect(feed.releases[0]?.updates).toHaveLength(1);
		expect(only?.new.map((i) => i.title.en)).toEqual(["ok"]);
		expect(only?.new[0]?.screenshots.map((s) => s.url)).toEqual([
			"https://a/x.webp",
		]);
		expect(only?.fixed).toEqual([text("fixed")]);
	});
});

describe("runningRelease", () => {
	const feed = feedOf(
		rawRelease("web-2026-12-20", { stage: "web" }),
		rawRelease("1.2.0", { stage: null, unreleased: true }),
		rawRelease("1.1.0", { stage: "web", unreleased: true }),
		rawRelease("1.0.0"),
	);

	it("matches the phone's version exactly", () => {
		const id = (v: string | undefined) =>
			runningRelease(feed, { platform: "mobile", version: v })?.id ?? null;
		expect(id("1.0.0")).toBe("1.0.0");
		expect(id("1.1.0")).toBe("1.1.0");
		expect(id("1.0")).toBeNull();
		expect(id("0.9.0")).toBeNull();
		expect(id(undefined)).toBeNull();
	});

	it("is the newest release that reached a stage on the web", () => {
		expect(runningRelease(feed, { platform: "web" })?.id).toBe(
			"web-2026-12-20",
		);
		expect(
			runningRelease(feedOf(rawRelease("1.2.0", { stage: null })), {
				platform: "web",
			}),
		).toBeNull();
	});
});

describe("listedReleases", () => {
	const feed = feedOf(
		rawRelease("1.2.0", { stage: null, unreleased: true }),
		rawRelease("1.1.0", { stage: "web", unreleased: true }),
		rawRelease("web-2026-11-28", { stage: "web" }),
		rawRelease("1.0.0", { stage: "testflight" }),
	);
	const ids = (releases: { id: string }[]) => releases.map((r) => r.id);

	it("hides versions not in the App Store yet from a phone that does not run them", () => {
		expect(
			ids(listedReleases(feed, { platform: "mobile", version: "1.0.0" })),
		).toEqual(["web-2026-11-28", "1.0.0"]);
	});

	it("shows the unreleased version a phone runs", () => {
		expect(
			ids(listedReleases(feed, { platform: "mobile", version: "1.1.0" })),
		).toEqual(["1.1.0", "web-2026-11-28", "1.0.0"]);
	});

	it("shows everything that reached the web, newest first", () => {
		expect(ids(listedReleases(feed, { platform: "web" }))).toEqual([
			"1.1.0",
			"web-2026-11-28",
			"1.0.0",
		]);
	});
});

describe("releaseToAnnounce", () => {
	const feed = feedOf(
		rawRelease("1.1.0", { stage: "web", unreleased: true, date: "2026-12-11" }),
		rawRelease("1.0.0", { date: "2026-11-25" }),
	);
	const phone = (version: string) => ({ platform: "mobile", version }) as const;

	it("announces the phone's release once", () => {
		const first = releaseToAnnounce(feed, phone("1.0.0"), null);
		expect(first?.id).toBe("1.0.0");
		if (!first) return;
		expect(
			releaseToAnnounce(feed, phone("1.0.0"), seenReleaseKey(first)),
		).toBeNull();
	});

	it("announces again after an update to a newer version", () => {
		const old = feed.releases[1];
		if (!old) throw new Error("fixture");
		const next = feedOf(
			rawRelease("1.1.0", { date: "2026-12-11" }),
			rawRelease("1.0.0", { date: "2026-11-25" }),
		);
		expect(
			releaseToAnnounce(next, phone("1.1.0"), seenReleaseKey(old))?.id,
		).toBe("1.1.0");
	});

	it("never announces a version that is not in the App Store yet on the phone", () => {
		expect(releaseToAnnounce(feed, phone("1.1.0"), null)).toBeNull();
	});

	it("announces nothing for a version the feed does not have", () => {
		expect(releaseToAnnounce(feed, phone("2.0.0"), null)).toBeNull();
	});

	it("announces the web's release again after a new update in it", () => {
		const seen = releaseToAnnounce(feed, { platform: "web" }, null);
		expect(seen?.id).toBe("1.1.0");
		if (!seen) return;
		expect(
			releaseToAnnounce(feed, { platform: "web" }, seenReleaseKey(seen)),
		).toBeNull();
		const later = feedOf(
			rawRelease("1.1.0", {
				stage: "web",
				unreleased: true,
				date: "2026-12-18",
			}),
		);
		expect(
			releaseToAnnounce(later, { platform: "web" }, seenReleaseKey(seen))?.date,
		).toBe("2026-12-18");
	});
});

describe("fetchWhatsNewFeed", () => {
	it("fetches the feed", async () => {
		const fetcher = vi.fn(async () => Response.json(live));
		const feed = await fetchWhatsNewFeed(fetcher);
		expect(fetcher).toHaveBeenCalledWith(WHATS_NEW_FEED_URL);
		expect(feed?.releases).toHaveLength(2);
	});

	it("gives null offline, on a time-out, on an HTTP error and on bad JSON", async () => {
		const offline = async () => {
			throw new TypeError("Network request failed");
		};
		const timedOut = async () => {
			throw new DOMException("aborted", "AbortError");
		};
		const http = async () => new Response("nope", { status: 503 });
		const garbled = async () => new Response("{", { status: 200 });
		for (const fetcher of [offline, timedOut, http, garbled]) {
			expect(await fetchWhatsNewFeed(fetcher)).toBeNull();
		}
	});
});

describe("whatsNewDate", () => {
	it("keeps the calendar day", () => {
		const d = whatsNewDate("2026-12-01");
		expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 1]);
	});
});

describe("Helm's live feed before its first digest", () => {
	it("reads as a feed with no releases", () => {
		const feed = parseWhatsNewFeed({ ...live, releases: [] });
		expect(feed?.releases).toEqual([]);
		if (!feed) return;
		expect(listedReleases(feed, { platform: "web" })).toEqual([]);
		expect(releaseToAnnounce(feed, { platform: "web" }, null)).toBeNull();
	});
});
