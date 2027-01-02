import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
	ackOutcomeValidator,
	answerViaValidator,
	checks,
	clockEditValidator,
	connectionAuthValidator,
	connectionKindValidator,
	connectionPurposeValidator,
	connectionStatusValidator,
	defaultAnswerValidator,
	delegateValidator,
	delegationMatchValidator,
	deliveryStateValidator,
	itemIssueValidator,
	itemKindValidator,
	itemStatusValidator,
	linkValidator,
	localeValidator,
	optionValidator,
	originValidator,
	pullClockValidator,
	refValidator,
	resolveOutcomeValidator,
	routeActionTypeValidator,
	routeActionValidator,
	routeMatchValidator,
	ruleRecord,
	sectionValidator,
	setupBeforeValidator,
	setupChangeValidator,
	setupSnapshotValidator,
	setupStateValidator,
	snapshots,
	sourceFieldsValidator,
	sourceFilterValidator,
	sourceKindValidator,
	sourceUnsureValidator,
	startedThreadValidator,
	storedCallbackValidator,
	threadStartStateValidator,
	tierValidator,
} from "./lib/validators";

export { localeValidator };

/**
 * Helm's data model v2 with v2.1 (APP-1045, approved by Eric on 30 Nov 2026).
 * Every row has an owner, the Clerk user id, and every function scopes its
 * reads and writes to the caller through `lib/auth.ts`. There is no admin
 * view of another user's rows. The one exception is the job-failure
 * bookkeeping at the end (APP-1082): no owner, internal functions only.
 */
export default defineSchema({
	profiles: defineTable({
		clerkUserId: v.string(),
		name: v.optional(v.string()),
		locale: localeValidator,
		timezone: v.optional(v.string()),
		createdAt: v.number(),
	}).index("by_clerkUserId", ["clerkUserId"]),

	/**
	 * That an account deleted its Helm data (APP-1953): only the Clerk user id
	 * and when. While it exists Helm refuses every write that would start new
	 * data, so an open app or agent cannot put rows back; `profiles.restart`
	 * removes it when the user starts again.
	 */
	accountDeletions: defineTable({
		owner: v.string(),
		deletedAt: v.number(),
	}).index("by_owner", ["owner"]),

	/** A link to an outside service, typed by kind (v2.1). */
	connections: defineTable({
		owner: v.string(),
		kind: connectionKindValidator,
		provider: v.string(),
		auth: connectionAuthValidator,
		/** What the user calls it ("OpenBot Designer"); unique per owner and kind. */
		name: v.string(),
		/** The workspace, org or URL host it reaches, for display. */
		account: v.optional(v.string()),
		scopes: v.optional(v.array(v.string())),
		/** For a callback: where Helm posts, encrypted. */
		urlCipher: v.optional(v.string()),
		/** The token, key or signing secret, encrypted (AES-GCM). */
		secretCipher: v.optional(v.string()),
		keyVersion: v.optional(v.number()),
		/** An OAuth refresh token, encrypted (Linear's access tokens expire). */
		refreshCipher: v.optional(v.string()),
		/** When the OAuth access token expires, if it does. */
		tokenExpiresAt: v.optional(v.number()),
		/** The last four characters of the secret: all the UI ever shows. */
		secretHint: v.optional(v.string()),
		status: connectionStatusValidator,
		lastError: v.optional(v.string()),
		lastUsedAt: v.optional(v.number()),
		/**
		 * An issues connection Linear rate-limited (APP-1197): sync runs skip
		 * it until this time. The first good run clears it.
		 */
		backoffUntil: v.optional(v.number()),
		/**
		 * The last doubled back-off (one without Linear's own retry time),
		 * doubled on the next such one, up to an hour.
		 */
		backoffMs: v.optional(v.number()),
		/**
		 * Set on the one callback that receives "Prepare in T3" start requests
		 * (APP-1099); at most one per owner. Unset: an ordinary callback.
		 */
		purpose: v.optional(connectionPurposeValidator),
		/**
		 * A callback's cleanup operators (APP-2173): the owner's own connected
		 * apps that may retire other agents' open requests on this callback and
		 * acknowledge their answers and notes (`isCleanupOperator`). Set only
		 * from the Helm app. Unset grants nothing (the deprecated
		 * `HELM_CLEANUP_OPERATOR` fallback was retired in APP-2232).
		 */
		cleanupAgents: v.optional(v.array(delegateValidator)),
		createdAt: v.number(),
		updatedAt: v.number(),
	})
		.index("by_owner", ["owner"])
		.index("by_owner_kind", ["owner", "kind"]),

	/**
	 * What Helm pulls in by itself: an issue query per connection, run every
	 * five minutes (APP-1096, data model approved 4 Dec 2026).
	 */
	sources: defineTable({
		owner: v.string(),
		connectionId: v.id("connections"),
		kind: sourceKindValidator,
		/** What the user calls it ("Nog niet getriaged"). */
		name: v.string(),
		enabled: v.boolean(),
		/** Provider-neutral rule: provider ids, every set field must match. */
		filter: sourceFilterValidator,
		section: sectionValidator,
		/** Section `triaged` only: when an issue also shows in Nu. */
		unsure: v.optional(sourceUnsureValidator),
		/** How the row's App, Soort and Risico are read. */
		fields: v.optional(sourceFieldsValidator),
		cursor: v.optional(v.string()),
		/** The start of the last good sync; the apps show it. */
		lastSyncAt: v.optional(v.number()),
		/**
		 * The start of the last run applied to this source, good or failed:
		 * an older run that lands later changes nothing (APP-1326). Internal.
		 */
		lastRunAt: v.optional(v.number()),
		/** A code from `SOURCE_ERRORS`; cleared by the next good sync. */
		lastError: v.optional(v.string()),
		/** Issues that matched at the last good sync, before the 200 cap. */
		lastCount: v.optional(v.number()),
		lastUnsureCount: v.optional(v.number()),
		createdAt: v.number(),
		updatedAt: v.number(),
	})
		.index("by_owner", ["owner"])
		.index("by_connection", ["connectionId"])
		.index("by_owner_enabled", ["owner", "enabled"])
		// The sync cron reads only enabled sources (APP-1961).
		.index("by_enabled", ["enabled"]),

	/** Where an answer goes: generic actions, each bound to a connection. */
	routes: defineTable({
		owner: v.string(),
		name: v.string(),
		match: routeMatchValidator,
		actions: v.array(routeActionValidator),
		order: v.number(),
		enabled: v.boolean(),
		createdAt: v.number(),
		updatedAt: v.number(),
	}).index("by_owner_order", ["owner", "order"]),

	/** One thing that needs the user. */
	delegationRules: defineTable(ruleRecord)
		.index("by_owner", ["owner"])
		.index("by_owner_client", ["owner", "answerer.clientId"]),
	ruleReviews: defineTable({
		owner: v.string(),
		itemId: v.id("items"),
		ruleId: v.id("delegationRules"),
		week: v.string(),
		stats: v.object({
			answered: v.number(),
			reversed: v.number(),
			quietWeeks: v.number(),
		}),
		proposal: v.object({
			op: v.union(v.literal("widen"), v.literal("narrow")),
			match: delegationMatchValidator,
		}),
		ruleUpdatedAt: v.number(),
		state: v.union(
			v.literal("open"),
			v.literal("applied"),
			v.literal("kept"),
			v.literal("disabled"),
		),
		createdAt: v.number(),
		updatedAt: v.number(),
	})
		.index("by_item", ["itemId"])
		.index("by_owner_rule_week", ["owner", "ruleId", "week"])
		.index("by_owner", ["owner"]),
	/**
	 * A pulled row's Triaged edits, per rule the newest (APP-1326,
	 * `lib/edits.ts`), at most `CLOCK_RULES`. Internal: the row's
	 * `pullClock.edits` points here.
	 */
	pullEdits: defineTable({
		owner: v.string(),
		itemId: v.id("items"),
		edits: v.array(clockEditValidator),
	}).index("by_owner", ["owner"]),
	items: defineTable({
		defaultAnswer: v.optional(defaultAnswerValidator),
		owner: v.string(),
		origin: originValidator,
		section: sectionValidator,
		kind: itemKindValidator,
		title: v.string(),
		/** App or project tag ("Gather"), shown with its dot. */
		app: v.optional(v.string()),
		/** `app` trimmed and lowercased, for the app filter's index. */
		appKey: v.optional(v.string()),
		/** "Waarom jij": required from agents, shown as missing otherwise. */
		why: v.optional(v.string()),
		summary: v.optional(v.string()),
		/** Markdown, collapsed under "Details". */
		checks,
		details: v.optional(v.string()),
		question: v.optional(v.string()),
		options: v.array(optionValidator),
		/** Index into `options` of the recommended one. */
		recommended: v.optional(v.number()),
		/** Where the agent is unsure (Twijfel in Triaged). */
		uncertainty: v.optional(v.string()),
		links: v.array(linkValidator),
		refs: v.array(refValidator),
		tier: v.optional(tierValidator),
		callback: v.optional(storedCallbackValidator),
		/** Blocks other work: drives the orange marking. */
		blocksWork: v.boolean(),
		/** For hands-on and test items: "~25 min". */
		estimateMinutes: v.optional(v.number()),
		/** Unique per owner: a post with the same key returns this item. */
		dedupeKey: v.string(),
		/** SHA-256 of the posted fields: the same key with other input fails. */
		postHash: v.string(),
		status: itemStatusValidator,
		/** A pulled issue's provider fields (APP-1096). */
		issue: v.optional(itemIssueValidator),
		/** When the source made it, for pulled items; sorting uses it. */
		sourceCreatedAt: v.optional(v.number()),
		/**
		 * Pulled items: the order of syncs and Triaged edits by Linear's
		 * clock (APP-1326, `lib/edits.ts`). Internal, never sent to apps.
		 */
		pullClock: v.optional(pullClockValidator),
		createdAt: v.number(),
		updatedAt: v.number(),
		answeredAt: v.optional(v.number()),
		closedAt: v.optional(v.number()),
		/** Why it closed without an answer in Helm (`resolve_item`). */
		outcome: v.optional(
			v.object({
				type: resolveOutcomeValidator,
				note: v.optional(v.string()),
			}),
		),
		/**
		 * Written by `testData.load` (APP-2270). A test item and its answers,
		 * notes and audit rows go with `testData.clear`. It never starts a
		 * delivery, push, default answer or rule, and connected apps never see it.
		 */
		isTestData: v.optional(v.boolean()),
	})
		.index("by_owner_dedupeKey", ["owner", "dedupeKey"])
		.index("by_owner_isTestData", ["owner", "isTestData"])
		.index("by_owner_status_created", ["owner", "status", "createdAt"])
		.index("by_owner_status_origin_created", [
			"owner",
			"status",
			"origin.type",
			"createdAt",
		])
		.index("by_owner_status_origin_uncertainty", [
			"owner",
			"status",
			"origin.type",
			"uncertainty",
			"createdAt",
		])
		.index("by_owner_section_status", ["owner", "section", "status"])
		.index("by_owner_appKey_status", ["owner", "appKey", "status"])
		.index("by_owner_status_updated", ["owner", "status", "updatedAt"])
		.index("by_owner_updated", ["owner", "updatedAt"])
		/** Across owners: the sweep of stale Claude Code prompts (APP-1898). */
		.index("by_status_kind_created", ["status", "kind", "createdAt"]),

	/** The user's answer to an item. An item has at most one current answer. */
	answers: defineTable({
		owner: v.string(),
		itemId: v.id("items"),
		/** The option label as shown, and its index. */
		choice: v.string(),
		checkResults: snapshots,
		choiceIndex: v.number(),
		comment: v.optional(v.string()),
		/** For merges: the commit the user saw. */
		headSha: v.optional(v.string()),
		via: answerViaValidator,
		ruleId: v.optional(v.id("delegationRules")),
		delegate: v.optional(delegateValidator),
		reversedAt: v.optional(v.number()),
		reverses: v.optional(v.id("answers")),
		at: v.number(),
		/** Set when the item is reopened: this answer no longer counts. */
		supersededAt: v.optional(v.number()),
		/** Not acknowledged and not superseded: what an agent still has to act on. */
		waiting: v.boolean(),
		/** The connected app that posted the item, for `list_answers` `mine`. */
		clientId: v.optional(v.string()),
		/** An agent read it through MCP ("Opgehaald via MCP"). */
		fetchedAt: v.optional(v.number()),
		/** The agent's report after acting on it (`ack_answer`). */
		ack: v.optional(
			v.object({
				outcome: ackOutcomeValidator,
				result: v.optional(v.string()),
				clientId: v.optional(v.string()),
				at: v.number(),
			}),
		),
	})
		.index("by_item", ["itemId"])
		.index("by_owner_at", ["owner", "at"])
		.index("by_owner_rule_at", ["owner", "ruleId", "at"])
		.index("by_owner_via_at", ["owner", "via", "at"])
		.index("by_owner_waiting_at", ["owner", "waiting", "at"])
		.index("by_owner_client_waiting_at", ["owner", "clientId", "waiting", "at"])
		.index("by_owner_client_at", ["owner", "clientId", "at"]),

	/**
	 * A note without an answer (APP-1833, designs/item/notes_final.md): the
	 * user's remark on an open item. Apart from `answers`, so it never takes
	 * the item's one current answer and never starts deliveries.
	 */
	notes: defineTable({
		owner: v.string(),
		itemId: v.id("items"),
		text: v.string(),
		at: v.number(),
		/** Not acknowledged yet: what an agent still has to act on. */
		waiting: v.boolean(),
		/** The connected app that posted the item, for `list_answers` `mine`. */
		clientId: v.optional(v.string()),
		/** An agent read it through MCP. */
		fetchedAt: v.optional(v.number()),
		/** The agent's reply after acting on it (`ack_note`). */
		ack: v.optional(
			v.object({
				result: v.optional(v.string()),
				clientId: v.optional(v.string()),
				at: v.number(),
			}),
		),
	})
		.index("by_item_at", ["itemId", "at"])
		.index("by_owner_at", ["owner", "at"])
		.index("by_owner_waiting_at", ["owner", "waiting", "at"])
		.index("by_owner_client_waiting_at", ["owner", "clientId", "waiting", "at"])
		.index("by_owner_client_at", ["owner", "clientId", "at"]),

	/** One route action or callback for one answer. */
	deliveries: defineTable({
		owner: v.string(),
		answerId: v.id("answers"),
		itemId: v.id("items"),
		routeId: v.optional(v.id("routes")),
		action: routeActionTypeValidator,
		connectionId: v.optional(v.id("connections")),
		/** True for the item's own callback rather than a route's action. */
		itemCallback: v.boolean(),
		event: v.optional(v.literal("reversed")),
		state: deliveryStateValidator,
		attempts: v.number(),
		nextAttemptAt: v.optional(v.number()),
		/** A run is sending this attempt until then; no other run may. */
		claimedUntil: v.optional(v.number()),
		/** Which run holds the claim; only its result is recorded. */
		claimId: v.optional(v.string()),
		lastError: v.optional(v.string()),
		result: v.optional(v.string()),
		createdAt: v.number(),
		updatedAt: v.number(),
	})
		.index("by_answer", ["answerId"])
		.index("by_item_callback_state", ["itemId", "itemCallback", "state"])
		.index("by_owner_created", ["owner", "createdAt"])
		.index("by_state_next", ["state", "nextAttemptAt"]),

	/**
	 * "Prepare in T3" (APP-1099, designs/item/APP-1099-data-model.md,
	 * approved by Eric on 4 Dec 2026): at most one row per `hands` item, the
	 * request for an idle T3 thread and what came back.
	 */
	threadStarts: defineTable({
		owner: v.string(),
		itemId: v.id("items"),
		/** The "T3 start" callback connection the latest request went to. */
		connectionId: v.id("connections"),
		state: threadStartStateValidator,
		/**
		 * 128 random bits, new per attempt. Sent only in the signed webhook
		 * body; the write-back must repeat it. Never exported, never shown.
		 */
		requestId: v.string(),
		/** Requests sent: 1 on the first tap, +1 per "Opnieuw". */
		attempts: v.number(),
		/** The latest request; it times out 60 s later. */
		requestedAt: v.number(),
		/** Short English reason for logs; the UI shows its own copy. */
		lastError: v.optional(v.string()),
		thread: v.optional(startedThreadValidator),
		/** The filled-in prompt as the T3 task wrote it; shown as is. */
		prompt: v.optional(v.string()),
		readyAt: v.optional(v.number()),
		/** The connected app that wrote the thread back, for the audit trail. */
		clientId: v.optional(v.string()),
		createdAt: v.number(),
		updatedAt: v.number(),
	})
		.index("by_item", ["itemId"])
		.index("by_owner", ["owner"]),

	/**
	 * Setup proposals (APP-1176, designs/item/APP-1176-data-model.md,
	 * approved by Eric on 8 Dec 2026): at most one row per `setup` item, the
	 * exact change an agent proposed, the snapshot that detects staleness,
	 * and what approving created. "Stale" is computed live, never stored.
	 */
	setupProposals: defineTable({
		owner: v.string(),
		itemId: v.id("items"),
		change: setupChangeValidator,
		/** Each changed or disabled route as it was at proposal time. */
		before: v.array(setupBeforeValidator),
		snapshot: setupSnapshotValidator,
		state: setupStateValidator,
		/** What approving created or changed; never a secret. */
		applied: v.optional(
			v.object({
				connectionIds: v.array(v.id("connections")),
				routeIds: v.array(v.id("routes")),
				at: v.number(),
			}),
		),
		/** The connected app that proposed it, for the audit trail. */
		clientId: v.string(),
		createdAt: v.number(),
		updatedAt: v.number(),
	})
		.index("by_item", ["itemId"])
		.index("by_owner", ["owner"]),

	/** Per user; a missing row means every default. */
	settings: defineTable({
		owner: v.string(),
		/** Sections with notifications on, and since when (off by default). */
		notifications: v.array(
			v.object({ section: sectionValidator, since: v.number() }),
		),
		/** "Twijfel in Triaged" is its own notification toggle. */
		notifyUnsure: v.optional(v.number()),
		liveActivity: v.boolean(),
		quietHours: v.object({
			enabled: v.boolean(),
			from: v.string(),
			to: v.string(),
		}),
		hiddenSections: v.array(sectionValidator),
		/**
		 * "Open in T3" adds the factory's runbook, Infisical and AppElent
		 * repositories (APP-1960); unset means off.
		 */
		t3Factory: v.optional(v.boolean()),
		updatedAt: v.number(),
	}).index("by_owner", ["owner"]),

	/**
	 * An account's counters behind `USER_LIMITS` (APP-1961): at most one row
	 * per owner, written on first use. Small, so a limit check never reads
	 * whole items.
	 */
	usage: defineTable({
		owner: v.string(),
		/** When the posts of the last hour were made, oldest first (at most `postsPerHour`). */
		recentPosts: v.optional(v.array(v.number())),
		/** When the latest requested sync run starts: now, or after the cool-down. */
		syncAt: v.optional(v.number()),
		/** When the run now going started; unset when none runs. */
		syncRunningSince: v.optional(v.number()),
		/** A run was asked for while one ran: it starts when that one ends. */
		syncPending: v.optional(v.boolean()),
	}).index("by_owner", ["owner"]),

	/**
	 * One per open item an agent or the app posted (APP-1961), kept by the
	 * mutations that open and close items: `openItemsLimit` counts these
	 * instead of the items.
	 */
	openPosts: defineTable({
		owner: v.string(),
		itemId: v.id("items"),
	})
		.index("by_owner", ["owner"])
		.index("by_item", ["itemId"]),

	/** Per iPhone. */
	devices: defineTable({
		owner: v.string(),
		/** Stable per install, chosen by the app. */
		installationId: v.string(),
		name: v.optional(v.string()),
		pushToken: v.optional(v.string()),
		liveActivityToken: v.optional(v.string()),
		/**
		 * The Secure Enclave key (P-256, SPKI base64) that signs merge and
		 * release answers behind Face ID. Registered after a full sign-in.
		 */
		publicKey: v.optional(v.string()),
		/** When the server last accepted a Face ID signature: opens the 5-minute window. */
		confirmedAt: v.optional(v.number()),
		registeredAt: v.number(),
		updatedAt: v.number(),
		lastSeenAt: v.number(),
	})
		.index("by_owner", ["owner"])
		.index("by_owner_installation", ["owner", "installationId"])
		.index("by_installation", ["installationId"])
		.index("by_pushToken", ["pushToken"]),

	/** Who did what to an item. */
	audit: defineTable({
		owner: v.string(),
		/** `user`, or `agent:<client id>`, or `helm` for deliveries and the prompt sweep. */
		actor: v.string(),
		action: v.string(),
		itemId: v.optional(v.id("items")),
		detail: v.optional(v.string()),
		at: v.number(),
	})
		.index("by_owner_at", ["owner", "at"])
		.index("by_item", ["itemId"]),
});
