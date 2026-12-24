/**
 * What a report from inside Helm is and where it started (APP-1834). Sentry's
 * feedback form has no category, so Helm asks "Probleem" or "Verbetering"
 * first and adds the answer, the page and the open item as tags on the
 * feedback event. The Sentry → Linear path tells suggestions from bugs by
 * `feedback_kind`.
 */

export const FEEDBACK_KINDS = ["problem", "improvement"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Where the report started: the always-visible entry, Settings, the item menu, or a shake. */
export type FeedbackEntry = "menu" | "settings" | "item" | "shake";

export type FeedbackContext = {
	kind: FeedbackKind;
	entry: FeedbackEntry;
	/** The page path, without query or hash. */
	route?: string;
	itemId?: string;
};

/** Sentry keeps at most 200 characters of a tag value. */
const TAG_MAX = 200;

/** The item id in a web (`/i/<id>`) or iPhone (`/item/<id>`) path. */
export function itemIdFromPath(path: string): string | undefined {
	const match = /^\/(?:i|item)\/([^/?#]+)/.exec(path);
	if (!match?.[1]) return undefined;
	try {
		return decodeURIComponent(match[1]);
	} catch {
		return match[1];
	}
}

/** The tags one report carries. */
export function feedbackTags(context: FeedbackContext): Record<string, string> {
	const tags: Record<string, string> = {
		feedback_kind: context.kind,
		feedback_entry: context.entry,
	};
	const route = context.route?.split(/[?#]/)[0];
	if (route) tags.route = route.slice(0, TAG_MAX);
	if (context.itemId) tags.item_id = context.itemId.slice(0, TAG_MAX);
	return tags;
}

type TaggableEvent = { type?: string; tags?: { [key: string]: unknown } };

/**
 * Holds the context of the report being written and puts it on the next
 * feedback event. Tags go on that event only, never on the scope, so later
 * errors do not carry a `feedback_kind`. The context is used once; a form
 * opened without one (a shake) gets `fallback`.
 */
export function createFeedbackTagger(fallback?: FeedbackContext) {
	let pending: FeedbackContext | undefined;
	return {
		set(context: FeedbackContext) {
			pending = context;
		},
		/** The form closed without sending. */
		clear() {
			pending = undefined;
		},
		/** An event processor: register it with `Sentry.addEventProcessor`. */
		process<T extends TaggableEvent>(event: T): T & TaggableEvent {
			if (event.type !== "feedback") return event;
			const context = pending ?? fallback;
			pending = undefined;
			if (!context) return event;
			event.tags = { ...event.tags, ...feedbackTags(context) };
			return event;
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
