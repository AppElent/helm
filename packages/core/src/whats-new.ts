// "What's new" in Helm, read from the public feed on appelent.nl (APP-1958).
// appelent-site writes the release notes and publishes them per release:
// `content/whats-new/README.md` ("The feed") there is the schema. Both apps
// list the releases in their settings and show the release they run once
// after an update. Read-only and best-effort: a feed that will not load or
// parse shows nothing, and nothing waits for it.

export const WHATS_NEW_FEED_URL =
	"https://appelent.nl/apps/helm/whats-new.json";

/** The full page, for when the feed cannot be read. */
export const WHATS_NEW_PAGE: Localized = {
	nl: "https://appelent.nl/apps/helm/whats-new",
	en: "https://appelent.nl/en/apps/helm/whats-new",
};

/** The only schema this code reads. Adding fields keeps schema 1. */
const SCHEMA_VERSION = 1;

export type WhatsNewLocale = "nl" | "en";
export type Localized = Readonly<Record<WhatsNewLocale, string>>;

export interface WhatsNewScreenshot {
	readonly url: string;
	readonly width: number;
	readonly height: number;
	readonly alt: Localized;
}

export interface WhatsNewItem {
	readonly title: Localized;
	readonly body: Localized;
	readonly screenshots: readonly WhatsNewScreenshot[];
}

/** One day's changes inside a release. */
export interface WhatsNewUpdate {
	/** YYYY-MM-DD. */
	readonly date: string;
	readonly new: readonly WhatsNewItem[];
	readonly fixed: readonly Localized[];
}

/** web: production web app; app: an app update; testflight / store: a store build. */
export type WhatsNewStage = "web" | "app" | "testflight" | "store";

export interface WhatsNewRelease {
	/** The version, or `web-YYYY-MM-DD` for a web-only release. */
	readonly id: string;
	/** x.y.z; null for a web-only release. */
	readonly version: string | null;
	/** The stage every update reached; null when it is not out yet. */
	readonly stage: WhatsNewStage | null;
	/** The version is not in the App Store yet. */
	readonly unreleased: boolean;
	/** The newest update's date, YYYY-MM-DD. */
	readonly date: string;
	readonly page: Localized;
	/** Newest first. */
	readonly updates: readonly WhatsNewUpdate[];
}

export interface WhatsNewFeed {
	/** The full page on appelent.nl. */
	readonly page: Localized;
	/** Newest first. */
	readonly releases: readonly WhatsNewRelease[];
}

const STAGES: ReadonlySet<string> = new Set([
	"web",
	"app",
	"testflight",
	"store",
]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
	typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function localized(v: unknown): Localized | null {
	if (!isObject(v)) return null;
	const { nl, en } = v;
	return typeof nl === "string" && typeof en === "string" ? { nl, en } : null;
}

/** Keeps the items that parse: one broken entry never hides the rest. */
function each<T>(v: unknown, parse: (item: unknown) => T | null): T[] {
	return list(v).flatMap((item) => {
		const parsed = parse(item);
		return parsed === null ? [] : [parsed];
	});
}

function screenshot(v: unknown): WhatsNewScreenshot | null {
	if (!isObject(v)) return null;
	const { url, width, height } = v;
	const alt = localized(v.alt);
	if (typeof url !== "string" || !url.startsWith("https://") || !alt)
		return null;
	// The app lays the image out at its own aspect ratio before it loads.
	if (typeof width !== "number" || typeof height !== "number") return null;
	if (!(width > 0 && height > 0)) return null;
	return { url, width, height, alt };
}

function item(v: unknown): WhatsNewItem | null {
	if (!isObject(v)) return null;
	const title = localized(v.title);
	const body = localized(v.body);
	if (!title || !body) return null;
	return { title, body, screenshots: each(v.screenshots, screenshot) };
}

function update(v: unknown): WhatsNewUpdate | null {
	if (!isObject(v) || typeof v.date !== "string" || !DATE.test(v.date))
		return null;
	const news = each(v.new, item);
	const fixed = each(v.fixed, localized);
	if (news.length + fixed.length === 0) return null;
	return { date: v.date, new: news, fixed };
}

function release(v: unknown): WhatsNewRelease | null {
	if (!isObject(v)) return null;
	const { id, version, stage, unreleased, date } = v;
	const page = localized(v.page);
	if (typeof id !== "string" || !id || !page) return null;
	if (version !== null && typeof version !== "string") return null;
	if (stage !== null && !(typeof stage === "string" && STAGES.has(stage)))
		return null;
	if (typeof date !== "string" || !DATE.test(date)) return null;
	const updates = each(v.updates, update);
	if (updates.length === 0) return null;
	return {
		id,
		version,
		stage: stage as WhatsNewStage | null,
		unreleased: unreleased === true,
		date,
		page,
		updates,
	};
}

/**
 * The feed, or null when it is not one this code can read: another schema
 * version, another app, or no page. Releases and entries that do not parse
 * are left out.
 */
export function parseWhatsNewFeed(json: unknown): WhatsNewFeed | null {
	if (!isObject(json) || json.schemaVersion !== SCHEMA_VERSION) return null;
	if (json.app !== "helm") return null;
	const page = localized(json.page);
	if (!page) return null;
	return { page, releases: each(json.releases, release) };
}

/** What the feed needs from `fetch`; core has no DOM types. */
export type WhatsNewFetcher = (
	url: string,
) => Promise<{ readonly ok: boolean; json(): Promise<unknown> }>;

/**
 * Fetches and parses the feed. Never throws: offline, an HTTP error or a feed
 * it cannot read all give null. The caller's fetcher owns the time-out.
 */
export async function fetchWhatsNewFeed(
	fetcher: WhatsNewFetcher,
): Promise<WhatsNewFeed | null> {
	try {
		const response = await fetcher(WHATS_NEW_FEED_URL);
		if (!response.ok) return null;
		return parseWhatsNewFeed(await response.json());
	} catch {
		return null;
	}
}

/**
 * Which build is reading the feed. The phone knows its version. The web
 * deploys every merge to `main`, so it runs the newest release that reached
 * any stage; its own version number trails until the next store build.
 */
export type WhatsNewReader =
	| { readonly platform: "mobile"; readonly version: string | undefined }
	| { readonly platform: "web" };

/** The release this build runs, or null when the feed has none for it. */
export function runningRelease(
	feed: WhatsNewFeed,
	reader: WhatsNewReader,
): WhatsNewRelease | null {
	if (reader.platform === "web")
		return feed.releases.find((r) => r.stage !== null) ?? null;
	if (!reader.version) return null;
	return feed.releases.find((r) => r.version === reader.version) ?? null;
}

/**
 * The releases to list in settings, newest first. On the phone a version
 * that is not in the App Store yet shows only to a build that runs it; on
 * the web every release that reached the web shows.
 */
export function listedReleases(
	feed: WhatsNewFeed,
	reader: WhatsNewReader,
): WhatsNewRelease[] {
	if (reader.platform === "web")
		return feed.releases.filter((r) => r.stage !== null);
	const running = runningRelease(feed, reader);
	return feed.releases.filter((r) => !r.unreleased || r === running);
}

/**
 * What the seen-release marker stores. The date is part of it so the web,
 * which keeps adding updates to the release it runs, shows the release again
 * after each new update.
 */
export function seenReleaseKey(release: WhatsNewRelease): string {
	return `${release.id}@${release.date}`;
}

/**
 * The release to show once after an update, or null. `lastSeen` is the
 * stored `seenReleaseKey`, null when nothing was stored. On the phone a
 * version that is not in the App Store yet is never announced.
 */
export function releaseToAnnounce(
	feed: WhatsNewFeed,
	reader: WhatsNewReader,
	lastSeen: string | null,
): WhatsNewRelease | null {
	const running = runningRelease(feed, reader);
	if (!running) return null;
	if (reader.platform === "mobile" && running.unreleased) return null;
	return seenReleaseKey(running) === lastSeen ? null : running;
}

/** YYYY-MM-DD as a date at noon local time, so no time zone moves its day. */
export function whatsNewDate(date: string): Date {
	const [y, m, d] = date.split("-").map(Number);
	return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
}
