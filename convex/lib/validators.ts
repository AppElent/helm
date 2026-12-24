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
import { SETUP_STATES } from "@helm/core/setup";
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
	v.object({ type: v.literal("helm") }),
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

/**
 * A callback on its way in: the connection id is still the agent's text
 * until the insert checks it (`ownCallback`).
 */
export const postedCallbackValidator = v.object({
	...storedCallbackValidator.fields,
	connectionId: v.optional(v.string()),
});

export const routeMatchValidator = v.object({
	section: v.optional(sectionValidator),
	kind: v.optional(itemKindValidator),
	/** `mcp`, `pull` or `app`. */
	origin: v.optional(
		v.union(
			v.literal("mcp"),
			v.literal("pull"),
			v.literal("app"),
			v.literal("helm"),
		),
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
	v.literal("delegate"),
	v.literal("default"),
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

/**
 * Setup proposals (APP-1176, designs/item/APP-1176-data-model.md): a route
 * action whose connection is an existing one, or one the same proposal adds
 * (`ref`, only for `callback.notify`).
 */
function proposedActionShape<Connection extends Validator<string, "required">>(
	connectionId: Connection,
) {
	return v.object({
		type: routeActionTypeValidator,
		connection: v.union(
			v.object({ id: connectionId }),
			v.object({ ref: v.string() }),
		),
		template: v.optional(
			v.object({ nl: v.optional(v.string()), en: v.optional(v.string()) }),
		),
		value: v.optional(v.string()),
	});
}

function setupChangeShape<
	Route extends Validator<string, "required">,
	Connection extends Validator<string, "required">,
>(routeId: Route, connectionId: Connection) {
	const action = proposedActionShape(connectionId);
	return v.object({
		/** Callback connections to add. Max 5. */
		connections: v.array(
			v.object({
				/** Local key, so routes in the same proposal can point to it: "c1". */
				ref: v.string(),
				name: v.string(),
				url: v.string(),
			}),
		),
		/** Route operations. Max 20. */
		routes: v.array(
			v.union(
				v.object({
					op: v.literal("add"),
					name: v.string(),
					match: routeMatchValidator,
					actions: v.array(action),
					enabled: v.optional(v.boolean()),
				}),
				v.object({
					op: v.literal("change"),
					routeId,
					name: v.optional(v.string()),
					match: v.optional(routeMatchValidator),
					actions: v.optional(v.array(action)),
				}),
				v.object({ op: v.literal("disable"), routeId }),
			),
		),
	});
}

/** Exactly what approving a setup proposal does; never changes after the post. */
export const setupChangeValidator = setupChangeShape(
	v.id("routes"),
	v.id("connections"),
);

/**
 * A setup change as an agent sends it: route and connection ids are any
 * text, because production hides argument validation errors. Helm checks
 * them in `typedChange` and stores the typed `setupChangeValidator`.
 */
export const proposedChangeValidator = setupChangeShape(v.string(), v.string());

/** A changed or disabled route as it was at proposal time. */
export const setupBeforeValidator = v.object({
	routeId: v.id("routes"),
	name: v.string(),
	match: routeMatchValidator,
	actions: v.array(routeActionValidator),
	enabled: v.boolean(),
});

/** What must still be true to apply a setup proposal. */
export const setupSnapshotValidator = v.object({
	/** Every route the change touches, with its updatedAt at proposal time. */
	routes: v.array(v.object({ routeId: v.id("routes"), updatedAt: v.number() })),
	/** Every existing connection a proposed action uses, with its status then. */
	connections: v.array(
		v.object({
			connectionId: v.id("connections"),
			status: connectionStatusValidator,
		}),
	),
});

export const setupStateValidator = literals(SETUP_STATES);

/** Why a setup proposal cannot be applied now (computed live). */
export const setupStaleValidator = v.union(
	v.object({
		reason: v.literal("routeChanged"),
		name: v.string(),
		at: v.optional(v.number()),
	}),
	v.object({ reason: v.literal("connectionChanged"), name: v.string() }),
	v.object({ reason: v.literal("nameTaken"), name: v.string() }),
);

export const answererValidator = v.union(
	v.object({
		type: v.literal("agent"),
		/** The OAuth client id of the delegate's MCP connection (Caller.clientId). */
		clientId: v.string(),
		/** The name shown in Helm, from the agent's last post or chosen by the user. */
		name: v.string(),
	}),
	v.object({
		type: v.literal("default"),
		/** Minutes an item must wait unanswered. Min 30, max 10 080 (7 days). */
		afterMinutes: v.number(),
	}),
);

export const delegationMatchValidator = v.object({
	/** At least one. A `default` rule may not name `merge` or `release`. */
	sections: v.array(sectionValidator),
	/** The highest tier it covers. An item without a tier counts as "high". */
	maxTier: tierValidator,
	/** App tags (`items.appKey`); absent means every app. */
	apps: v.optional(v.array(v.string())),
	/** Asker client ids (`items.origin.clientId`); absent means every agent. Pulled and app items never match. */
	askers: v.optional(v.array(v.string())),
});

/** The weekly suggestion's change (APP-1624), frozen at posting. */
export const ruleProposalValidator = v.union(
	v.object({ op: v.literal("widen"), match: delegationMatchValidator }),
	v.object({
		op: v.literal("narrow"),
		match: delegationMatchValidator,
		/** What the reversals shared, for the reason line. */
		reason: v.object({
			by: v.union(v.literal("app"), v.literal("section"), v.literal("tier")),
			name: v.optional(v.string()),
			count: v.number(),
		}),
	}),
	/** The rule is at its narrowest: turning it off is the suggestion. */
	v.object({
		op: v.literal("disable"),
		reason: v.object({ count: v.number() }),
	}),
);

export const ruleReviewStateValidator = v.union(
	v.literal("open"),
	v.literal("applied"),
	v.literal("kept"),
	v.literal("disabled"),
	/** The rule was deleted before the user decided. */
	v.literal("obsolete"),
);

export const ruleReviewStatsValidator = v.object({
	answered: v.number(),
	reversed: v.number(),
	quietWeeks: v.number(),
});

export const defaultAnswerValidator = v.object({
	/** What the poster asked, in minutes. */
	afterMinutes: v.number(),
	/** When Helm will answer, or absent when it will not. */
	at: v.optional(v.number()),
	ruleId: v.optional(v.id("delegationRules")),
	/** Why Helm will not answer by default ("Gevraagd, niet toegestaan"). */
	ignored: v.optional(
		v.union(
			v.literal("noRule"),
			v.literal("noRecommendation"),
			v.literal("kindNotAllowed"),
			v.literal("takenOver"),
		),
	),
	/** The scheduled job, so a new decision cancels the old one. */
	jobId: v.optional(v.id("_scheduled_functions")),
});

export const delegateValidator = v.object({
	clientId: v.string(),
	name: v.string(),
});
export const ruleFields = {
	name: v.string(),
	answerer: answererValidator,
	match: delegationMatchValidator,
	allowHighMerge: v.boolean(),
};
export const ruleRecord = {
	...ruleFields,
	owner: v.string(),
	enabled: v.boolean(),
	createdAt: v.number(),
	updatedAt: v.number(),
	disabledAt: v.optional(v.number()),
};

/** One rule's newest Triaged edit in a pulled row's order (`edits.ts`). */
export const clockEditValidator = v.object({
	rule: v.string(),
	field: v.union(
		v.literal("app"),
		v.literal("priority"),
		v.literal("risk"),
		v.literal("type"),
	),
	value: v.string(),
	linearAt: v.number(),
	/** When Helm first recorded it. */
	at: v.number(),
	ambiguous: v.optional(v.boolean()),
});

/**
 * A pulled row's order of syncs and Triaged edits (APP-1326, `edits.ts`),
 * kept small on the row: the newest Linear time a sync read and the newest
 * an edit carries. The edits themselves are in `pullEdits`, read only when
 * one can outweigh a snapshot.
 */
export const pullClockValidator = v.object({
	syncedAt: v.optional(v.number()),
	/** When Helm recorded the newest edit answer, kept or not. */
	editedAt: v.optional(v.number()),
	/** The newest Linear time of an edit in `edits`. */
	newestEditAt: v.optional(v.number()),
	/** The row's `pullEdits` document, once it has an edit. */
	edits: v.optional(v.id("pullEdits")),
	/**
	 * A row from before the clock whose audit history is still being read:
	 * the creation time of the last audit row read. Gone once all are read.
	 */
	legacyAfter: v.optional(v.number()),
});
