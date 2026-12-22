import { fmt, type Locale } from "./i18n.ts";
import { waitTemplate } from "./inbox.ts";
import type { Item } from "./items.ts";
import { PHONE_MESSAGES } from "./messages.ts";
import { isInNow, waitLabel } from "./phone-inbox.ts";
import { SECTION_KEYS, SECTION_SYMBOLS, type SectionKey } from "./sections.ts";

/**
 * The Live Activity contract (designs/helm_final.md, "Live Activity"). The
 * widget runs in an isolated runtime without the catalog, so every string
 * arrives ready to show. The server sends exactly these props by push
 * (APNs `liveactivity`, content-state `{ name: LIVE_ACTIVITY_NAME, props:
 * JSON.stringify(props) }`); the app uses the same builder when it starts or
 * updates the activity itself.
 */
export const LIVE_ACTIVITY_NAME = "HelmInbox";

export type LiveActivityProps = {
	/** "Helm", next to the mark. */
	appName: string;
	count: number;
	/** "4 wachten" (lock screen, right). */
	waiting: string;
	/** "4 wachten op jou" (expanded). */
	waitingOnYou: string;
	/** "26u", in accent. */
	oldestAge: string;
	/** "oudste 26u" (expanded). */
	oldestLabel: string;
	oldestTitle: string;
	/** "Mergen · oudste, wacht" (lock screen subline, age follows in accent). */
	oldestLine: string;
	/** "Mergen · Gather · daarna {next}" (expanded). */
	expandedLine: string;
	/** Top four sections by count. */
	sections: { symbol: string; count: number }[];
	/** "+2" when more sections have items; empty otherwise. */
	more: string;
	openLabel: string;
	/** Deep link to the oldest item, in the install's scheme. */
	url: string;
};

export type LiveActivityOptions = {
	/**
	 * The URL scheme of the install that shows the activity (`helm`,
	 * `helm-preview` or `helm-dev`), so a tap opens that app and not another
	 * variant installed beside it.
	 */
	scheme: string;
	/** Sections the user hid from Nu; the Live Activity leaves them out too. */
	hiddenSections?: readonly SectionKey[];
};

/** Null when nothing waits: the activity ends. */
export function liveActivityProps(
	items: Item[],
	now: number,
	locale: Locale,
	{ scheme, hiddenSections = [] }: LiveActivityOptions,
): LiveActivityProps | null {
	const t = PHONE_MESSAGES[locale];
	const open = items
		.filter((item) => isInNow(item) && !hiddenSections.includes(item.section))
		.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
	const [oldest, next] = open;
	if (!oldest) return null;
	const wait = waitLabel(oldest.createdAt, now);
	const age = fmt(waitTemplate(wait.unit, t.inbox), { n: wait.value });
	const section = t.sections[oldest.section];
	const counts = SECTION_KEYS.map((key) => ({
		key,
		count: open.filter((item) => item.section === key).length,
	}))
		.filter((entry) => entry.count > 0)
		.sort((a, b) => b.count - a.count);
	const top = counts.slice(0, 4);
	const rest = counts.slice(4).reduce((sum, entry) => sum + entry.count, 0);
	return {
		appName: t.app.name,
		count: open.length,
		waiting: fmt(t.liveActivity.waiting, { n: open.length }),
		waitingOnYou: fmt(t.liveActivity.waitingOnYou, { n: open.length }),
		oldestAge: age,
		oldestLabel: fmt(t.liveActivity.oldest, { age }),
		oldestTitle: oldest.title,
		oldestLine: fmt(t.liveActivity.oldestLine, { section }),
		expandedLine: [
			section,
			oldest.app,
			next ? fmt(t.liveActivity.next, { next: next.title }) : null,
		]
			.filter(Boolean)
			.join(" · "),
		sections: top.map((entry) => ({
			symbol: SECTION_SYMBOLS[entry.key],
			count: entry.count,
		})),
		more: rest > 0 ? fmt(t.liveActivity.more, { n: rest }) : "",
		openLabel: t.liveActivity.open,
		url: `${scheme}://item/${encodeURIComponent(oldest.id)}`,
	};
}
