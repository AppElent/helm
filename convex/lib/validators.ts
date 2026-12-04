import {
	ACK_OUTCOMES,
	CONNECTION_AUTHS,
	CONNECTION_KINDS,
	CONNECTION_STATUSES,
	DELIVERY_STATES,
	ITEM_KINDS,
	ITEM_STATUSES,
	REF_KINDS,
	RESOLVE_OUTCOMES,
	ROUTE_ACTION_TYPES,
	SECTIONS,
	SOURCE_KINDS,
	TIERS,
} from "@helm/core/model";
import {
	ISSUE_PRIORITIES,
	SOURCE_SECTIONS,
	UNSURE_MISSING,
} from "@helm/core/sources";
import { THREAD_START_STATES } from "@helm/core/thread-start";
import { type Validator, v } from "convex/values";

/** A union of string literals, from one of the shared lists in `@helm/core/model`. */
function literals<const T extends readonly [string, string, ...string[]]>(
	values: T,
) {
	const [first, second, ...rest] = values;
	return v.union(
		v.literal(first),
		v.literal(second),
		...rest.map((value) => v.literal(value)),
	) as unknown as Validator<T[number]>;
}

export const localeValidator = v.union(v.literal("nl"), v.literal("en"));
export const sectionValidator = literals(SECTIONS);
export const itemKindValidator = literals(ITEM_KINDS);
export const itemStatusValidator = literals(ITEM_STATUSES);
export const resolveOutcomeValidator = literals(RESOLVE_OUTCOMES);
export const tierValidator = literals(TIERS);
export const refKindValidator = literals(REF_KINDS);
export const deliveryStateValidator = literals(DELIVERY_STATES);
export const ackOutcomeValidator = literals(ACK_OUTCOMES);
export const connectionKindValidator = literals(CONNECTION_KINDS);
export const connectionAuthValidator = literals(CONNECTION_AUTHS);
export const connectionStatusValidator = literals(CONNECTION_STATUSES);
export const sourceKindValidator = literals(SOURCE_KINDS);
export const routeActionTypeValidator = literals(ROUTE_ACTION_TYPES);
export const threadStartStateValidator = literals(THREAD_START_STATES);

/** What a connection is for, beyond its kind (APP-1099). */
export const connectionPurposeValidator = v.literal("threadStart");

/** The idle T3 thread a start request produced. */
export const startedThreadValidator = v.object({
	id: v.string(),
	/** Its `t3-thread://v2/<environment>/<threadId>` link. */
	url: v.string(),
	title: v.optional(v.string()),
});

export const refValidator = v.object({
	kind: refKindValidator,
	provider: v.string(),
	externalId: v.string(),
	url: v.optional(v.string()),
	headSha: v.optional(v.string()),
});

export const optionValidator = v.object({
	label: v.string(),
	consequence: v.optional(v.string()),
	/** On a merge item: the option that merges (exactly one). */
	merges: v.optional(v.boolean()),
});

export const linkValidator = v.object({ label: v.string(), url: v.string() });

/** Who put an item in: an agent through MCP, or a source Helm pulls from. */
export const originValidator = v.union(
	v.object({
		type: v.literal("mcp"),
		/** The OAuth client id of the agent's connection. */
		clientId: v.string(),
		/** The name the agent gave itself, shown as "Gepost door {agent}". */
		agent: v.optional(v.string()),
	}),
	v.object({
		type: v.literal("app"),
	}),
	v.object({
		type: v.literal("pull"),
		sourceId: v.id("sources"),
		externalId: v.string(),
	}),
);

/**
 * Where to wake the asker when the user answers ("Direct answers"). Either a
 * saved callback connection (signed with its secret) or a one-off URL, such
 * as a T3 webhook task, stored encrypted. The webhook only says that the
 * item has an answer; the asker reads it through MCP.
 */
export const storedCallbackValidator = v.object({
	connectionId: v.optional(v.id("connections")),
	urlCipher: v.optional(v.string()),
	keyVersion: v.optional(v.number()),
	/** The URL's host, for display; the rest stays encrypted. */
	host: v.optional(v.string()),
});

export const routeMatchValidator = v.object({
	section: v.optional(sectionValidator),
	kind: v.optional(itemKindValidator),
	/** `mcp`, `pull` or `app`. */
	origin: v.optional(
		v.union(v.literal("mcp"), v.literal("pull"), v.literal("app")),
	),
	app: v.optional(v.string()),
});

export const routeActionValidator = v.object({
	type: routeActionTypeValidator,
	connectionId: v.id("connections"),
	/** Per language, for actions that write text (an issue comment). */
	template: v.optional(
		v.object({ nl: v.optional(v.string()), en: v.optional(v.string()) }),
	),
	/** A label, state or status name, for the actions that set one. */
	value: v.optional(v.string()),
});

export const answerViaValidator = v.union(
	v.literal("app"),
	v.literal("device"),
	v.literal("view"),
	v.literal("elicitation"),
);

export const sourceSectionValidator = literals(SOURCE_SECTIONS);
export const issuePriorityValidator = literals(ISSUE_PRIORITIES);

/** A source's rule (APP-1096): provider ids; every set field must match. */
export const sourceFilterValidator = v.object({
	project: v.optional(v.string()),
	labels: v.optional(v.array(v.string())),
	states: v.optional(v.array(v.string())),
	/** `"me"`, `"none"` or a provider user id. */
	assignee: v.optional(v.string()),
	/** A provider team id; unused for GitHub. */
	team: v.optional(v.string()),
	excludeLabels: v.optional(v.array(v.string())),
	age: v.optional(
		v.object({
			field: v.union(v.literal("created"), v.literal("updated")),
			op: v.union(v.literal("olderThan"), v.literal("within")),
			hours: v.number(),
		}),
	),
});

/** Section `triaged` only: when an issue is unsure and also shows in Nu. */
export const sourceUnsureValidator = v.object({
	labels: v.optional(v.array(v.string())),
	missing: v.optional(v.array(literals(UNSURE_MISSING))),
});

/** How a row's App, Soort and Risico are read from the issue. */
export const sourceFieldsValidator = v.object({
	app: v.optional(
		v.object({
			from: v.union(
				v.literal("project"),
				v.literal("team"),
				v.literal("labelPrefix"),
			),
			prefix: v.optional(v.string()),
		}),
	),
	type: v.optional(v.object({ labelGroup: v.string() })),
	/** Label names map to low | med | high, else hidden. */
	risk: v.optional(v.object({ labelGroup: v.string() })),
});

/** A pulled issue's provider fields on its item (`items.issue`). */
export const itemIssueValidator = v.object({
	priority: v.optional(issuePriorityValidator),
	/** A label name, free text. */
	type: v.optional(v.string()),
	state: v.optional(v.string()),
});
