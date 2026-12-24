/**
 * What a report from inside Helm is and where it started (APP-1834). Sentry's
 * feedback form has no category, so Helm asks "Probleem" or "Verbetering"
 * first and adds the answer, the page and the open item as tags on the
 * feedback event. The Sentry → Linear path tells suggestions from bugs by
 * `feedback_kind`.
 */

import { sanitizeText } from "./observability";

export const FEEDBACK_KINDS = ["problem", "improvement"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Where the report started: the always-visible entry, Settings, the item menu, or a shake. */
export type FeedbackEntry = "menu" | "settings" | "item" | "shake";

export type FeedbackContext = {
	kind: FeedbackKind;
	entry: FeedbackEntry;
	/** The route template (`/i/$itemId`), never a raw URL. */
	route?: string;
	itemId?: string;
};

/** Sentry keeps at most 200 characters of a tag value. */
const TAG_MAX = 200;

/**
 * Helm item ids are Convex ids or Linear-style keys: letters, digits, `-`
 * and `_`. Anything else in that place of a URL (an email, a token someone
 * pasted) is not an item and never becomes a tag.
 */
const ITEM_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The item id in a web (`/i/<id>`) or iPhone (`/item/<id>`) path. */
export function itemIdFromPath(path: string): string | undefined {
	const match = /^\/(?:i|item)\/([^/?#]+)/.exec(path);
	if (!match?.[1]) return undefined;
	let id = match[1];
	try {
		id = decodeURIComponent(id);
	} catch {
		return undefined;
	}
	return safeItemId(id);
}

/** `id` when it has the shape of a Helm item id, else nothing. */
export function safeItemId(id: string | undefined): string | undefined {
	return id && ITEM_ID.test(id) && sanitizeText(id) === id ? id : undefined;
}

/**
 * A route template for a tag: `/i/$itemId`, `/item/[id]`. Query and hash
 * go, layout segments (`/_app`, `/(app)`) go, and what still looks like an
 * email or credential is filtered.
 */
export function feedbackRoute(route: string): string | undefined {
	const path = route.split(/[?#]/)[0] ?? "";
	const segments = path
		.split("/")
		.filter((segment) => segment && !/^(?:_[^/]*|\([^/)]*\))$/.test(segment))
		.map(decodeSegment);
	if (path.startsWith("/") || segments.length > 0) {
		return sanitizeText(`/${segments.join("/")}`).slice(0, TAG_MAX);
	}
	return undefined;
}

/** Decoded, so an encoded email (`%40`) is filtered too. */
function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return "[Filtered]";
	}
}

/** The tags one report carries. */
export function feedbackTags(context: FeedbackContext): Record<string, string> {
	const tags: Record<string, string> = {
		feedback_kind: context.kind,
		feedback_entry: context.entry,
	};
	const route = context.route ? feedbackRoute(context.route) : undefined;
	if (route) tags.route = route;
	const itemId = safeItemId(context.itemId);
	if (itemId) tags.item_id = itemId;
	return tags;
}

type TaggableEvent = { tags?: { [key: string]: unknown } };

/**
 * Holds the context of the report being written. Register `tag` on the
 * client's `beforeSendFeedback` hook: Sentry runs it synchronously inside
 * `captureFeedback`, so the tags land on that feedback event only, never on
 * the scope, and never on a later error. The context stays until `clear`
 * (the form closed or sent), so a submit that failed and is retried keeps
 * its tags.
 */
export function createFeedbackTagger() {
	let current: FeedbackContext | undefined;
	return {
		set(context: FeedbackContext) {
			current = context;
		},
		clear() {
			current = undefined;
		},
		/** For `client.on("beforeSendFeedback", …)`. */
		tag(event: TaggableEvent) {
			if (!current) return;
			event.tags = { ...event.tags, ...feedbackTags(current) };
		},
	};
}

export type FeedbackTagger = ReturnType<typeof createFeedbackTagger>;

type FeedbackText = {
	report: string;
	message: string;
	description: string;
	suggest: string;
	improvementMessage: string;
	improvementDescription: string;
};

/** The form's title and question for one kind of report. */
export function feedbackFormCopy(text: FeedbackText, kind: FeedbackKind) {
	return kind === "improvement"
		? {
				title: text.suggest,
				message: text.improvementMessage,
				description: text.improvementDescription,
			}
		: {
				title: text.report,
				message: text.message,
				description: text.description,
			};
}
