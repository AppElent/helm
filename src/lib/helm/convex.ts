import { providerName } from "@helm/core/connections";
import type { Locale } from "@helm/core/i18n";
import { LIMITS } from "@helm/core/model";
import {
	type RuleReviewDecision,
	reviewDecisions,
} from "@helm/core/rule-review";
import type { SetupSecret } from "@helm/core/setup";
import {
	appEditable,
	groupEditable,
	type SourceView,
	sourceErrorOf,
	unsureView,
} from "@helm/core/sources";
import type {
	Answer,
	Connection,
	Delivery,
	Device,
	Item,
	ItemKind,
	McpAgent,
	Provider,
	Ref,
	Route,
	RouteAction,
	SectionKey,
	Settings,
	TriageIssue,
} from "@helm/core/view";
import { prHead } from "@helm/core/view";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import type { BehalfAnswer, HelmApi, HelmSnapshot } from "./api";

/**
 * The web app's data over Convex (APP-1048 functions), behind the same
 * `HelmApi` the fake implements. It watches the signed-in user's queries,
 * maps them to the view types the screens use, and turns each action into a
 * Convex call. Nieuw and Triaged are the open rows the issue sources pulled
 * (APP-1096); their field edits go to Linear (APP-1198). Not built on the
 * server yet, and refused with `actionUnavailable`: PR status, route tests
 * and revoking an agent (APP-1051).
 */

/** What this module needs of `ConvexReactClient`, so tests can pass a stub. */
export type ConvexLike = {
	watchQuery<Q extends FunctionReference<"query">>(
		query: Q,
		args: Q["_args"],
	): {
		onUpdate(callback: () => void): () => void;
		localQueryResult(): FunctionReturnType<Q> | undefined;
	};
	query<Q extends FunctionReference<"query">>(
		query: Q,
		args: Q["_args"],
	): Promise<FunctionReturnType<Q>>;
	mutation<M extends FunctionReference<"mutation">>(
		mutation: M,
		args: M["_args"],
	): Promise<FunctionReturnType<M>>;
	action<A extends FunctionReference<"action">>(
		action: A,
		args: A["_args"],
	): Promise<FunctionReturnType<A>>;
};

type OpenItems = FunctionReturnType<typeof api.items.listOpen>;
type ServerItem = OpenItems[number];
type AnsweredRows = FunctionReturnType<typeof api.items.listAnswered>;
/** What an answer's detail, Reopen and Resend need of a row. */
type AnswerRow = Pick<AnsweredRows[number], "item" | "answer" | "deliveries">;
type ServerSettings = FunctionReturnType<typeof api.settings.get>;
type ServerDevices = FunctionReturnType<typeof api.devices.list>;
type ServerConnections = FunctionReturnType<typeof api.connections.list>;
type ServerConnection = ServerConnections["connections"][number];
type ServerRoutes = FunctionReturnType<typeof api.routes.list>;
type ServerRoute = ServerRoutes[number];
type ServerSources = FunctionReturnType<typeof api.sources.list>;
type ServerSetup = FunctionReturnType<typeof api.setupProposals.list>;
type ServerBehalf = FunctionReturnType<typeof api.answers.listBehalf>;
type ServerAnswer = ServerBehalf[number]["answer"];

/** The raw query results the snapshot is built from. */
export type ServerState = {
	open: OpenItems;
	answered: AnsweredRows;
	settings: ServerSettings;
	devices: ServerDevices;
	connections: ServerConnections;
	routes: ServerRoutes;
	sources: ServerSources;
	setup: ServerSetup;
	behalf: ServerBehalf;
};

/** A failure shaped like a ConvexError, so the UI handles both the same way. */
function fail(code: string): never {
	throw Object.assign(new Error(code), { data: { code } });
}

const VIEW_KINDS: readonly ItemKind[] = [
	"design",
	"datamodel",
	"merge",
	"release",
	"choice",
	"feedback",
	"test",
	"hands",
	"setup",
	"ruleReview",
	"plan",
	"permission",
];

/** The stored model names options by index; the view by id. */
export function optionIndex(optionId: string): number {
	const index = Number(optionId);
	return Number.isInteger(index) && index >= 0 ? index : -1;
}

export function toViewItem(item: ServerItem): Item {
	const origin: Item["origin"] =
		item.origin.type === "mcp"
			? { type: "mcp", client: item.origin.agent ?? item.origin.clientId }
			: item.origin.type === "pull"
				? {
						type: "pull",
						provider: (item.refs[0]?.provider ?? "linear") as Provider,
					}
				: { type: "mcp", client: "Helm" };
	return {
		id: item.id,
		origin,
		// Merge and release always show in their own section, where the app
		// asks for the recent sign-in the server requires for those kinds.
		section:
			item.kind === "merge" || item.kind === "release"
				? item.kind
				: item.section,
		// Triage items show as a decision; the view has no triage kind.
		kind: VIEW_KINDS.includes(item.kind as ItemKind)
			? (item.kind as ItemKind)
			: "choice",
		title: item.title,
		app: item.app,
		why: item.why,
		summary: item.summary,
		details: item.details,
		question: item.question,
		options: item.options.map((option, index) => ({
			id: String(index),
			label: option.label,
			consequence: option.consequence,
			merges: option.merges,
		})),
		recommended:
			item.recommended === undefined ? undefined : String(item.recommended),
		uncertainty: item.uncertainty,
		links: item.links,
		refs: item.refs.map(
			(ref): Ref => ({
				kind: ref.kind,
				provider: ref.provider as Provider,
				externalId: ref.externalId,
				url: ref.url ?? "",
				headSha: ref.headSha,
			}),
		),
		tier: item.tier,
		hasCallback: item.callback !== undefined,
		blocksWork: item.blocksWork,
		estimateMinutes: item.estimateMinutes,
		status: item.status,
		closedAt: item.closedAt,
		outcome: item.outcome?.type,
		createdAt: item.waitingSince,
		version: item.updatedAt,
		defaultAnswer: item.defaultAnswer,
	};
}

/** A stored answer as the screens read it; `deliveries` only for Beantwoord's rows. */
export function toViewAnswerOf(
	answer: ServerAnswer,
	item: Item,
	deliveries: Delivery[] = [],
): Answer {
	return {
		id: answer.id,
		itemId: item.id,
		item: {
			title: item.title,
			section: item.section,
			app: item.app,
			refs: item.refs,
			options: item.options,
		},
		choice: answer.choice,
		choiceIndex: answer.choiceIndex,
		note: answer.comment,
		via: answer.via,
		delegate: answer.delegate,
		rule: answer.rule,
		reversed: answer.reversed || undefined,
		reverses: answer.reverses,
		ack: answer.ack,
		headSha: answer.headSha,
		at: answer.at,
		deliveries,
		pulledViaMcpAt: answer.fetchedAt,
	};
}

export function toBehalfAnswer(row: ServerBehalf[number]): BehalfAnswer {
	const item = toViewItem(row.item);
	return {
		answer: toViewAnswerOf(row.answer, item),
		item,
		replacement: row.replacement ? toViewAnswerOf(row.replacement, item) : null,
	};
}

function toViewAnswer(
	row: AnswerRow,
	connections: ServerConnection[],
): Answer | null {
	if (!row.answer) return null;
	const item = toViewItem(row.item);
	const deliveries = row.deliveries.map((delivery): Delivery => {
		const connection = connections.find((c) => c.id === delivery.connectionId);
		return {
			id: delivery.id,
			action: delivery.action,
			provider: (connection?.provider ?? "webhook") as Provider,
			target: connection?.name ?? row.item.callback?.host ?? "callback",
			state: delivery.state,
			at: delivery.updatedAt,
			result: delivery.result,
			lastError: delivery.lastError,
		};
	});
	return toViewAnswerOf(row.answer, item, deliveries);
}

function toViewSettings(settings: ServerSettings): Settings {
	const notifications: Settings["notifications"] = {};
	for (const { section, since } of settings.notifications)
		notifications[section] = since;
	if (settings.notifyUnsure !== null)
		notifications.unsure = settings.notifyUnsure;
	return {
		notifications,
		liveActivity: settings.liveActivity,
		quietHours: settings.quietHours,
		hiddenSections: settings.hiddenSections,
		t3Factory: settings.t3Factory,
	};
}

/**
 * What tells a connection from its siblings: the workspace or org, and for a
 * callback its name (unique), as its `account` is only the URL's host.
 */
function accountOf(row: Pick<ServerConnection, "kind" | "account" | "name">) {
	return row.kind === "callback" ? row.name : (row.account ?? row.name);
}

export function toViewConnection(
	row: ServerConnection,
	sources: SourceView[],
): Connection {
	return {
		id: row.id,
		kind: row.kind,
		provider: row.provider as Provider,
		account: accountOf(row),
		status: row.status,
		revokedAt: row.status === "revoked" ? row.updatedAt : undefined,
		lastSyncAt: row.lastUsedAt,
		lastSyncFailed: row.status === "error",
		secretLast4: row.secretHint,
		lastDeliveryAt: row.kind === "callback" ? row.lastUsedAt : undefined,
		sources: sources.filter((source) => source.connectionId === row.id),
	};
}

/** A route action's view id: the route and the action's place in it. */
function actionId(route: ServerRoute, index: number): string {
	return `${route.id}:${index}`;
}

/** Only routes for exactly one section show in Routes (W6). */
function sectionRoutes(routes: ServerRoutes, section: SectionKey) {
	return routes.filter(
		(route) =>
			route.match.section === section &&
			!route.match.kind &&
			!route.match.origin &&
			!route.match.app,
	);
}

function toViewRoutes(
	routes: ServerRoutes,
	connections: ServerConnection[],
): Route[] {
	const sections = [
		...new Set(
			routes.flatMap((route) =>
				route.match.section ? [route.match.section] : [],
			),
		),
	];
	return sections.map((section) => {
		const mine = sectionRoutes(routes, section);
		return {
			section,
			actions: mine.flatMap((route) =>
				route.actions.map((action, index): RouteAction => {
					const connection = connections.find(
						(c) => c.id === action.connectionId,
					);
					return {
						id: actionId(route, index),
						type: action.type,
						provider: (connection?.provider ?? "webhook") as Provider,
						target: connection?.name ?? action.value,
						template: action.template
							? {
									nl: action.template.nl ?? "",
									en: action.template.en ?? "",
								}
							: undefined,
					};
				}),
			),
			delivered7d: mine.reduce((sum, r) => sum + r.lastWeek.done, 0),
			failed7d: mine.reduce((sum, r) => sum + r.lastWeek.failed, 0),
		};
	});
}

function toAgents(items: ServerItem[]): McpAgent[] {
	const agents = new Map<string, McpAgent>();
	for (const item of items) {
		if (item.origin.type !== "mcp") continue;
		const id = item.origin.clientId;
		const current = agents.get(id);
		agents.set(id, {
			id,
			client: item.origin.agent ?? current?.client ?? id,
			itemCount: (current?.itemCount ?? 0) + 1,
			lastPostedAt: Math.max(current?.lastPostedAt ?? 0, item.createdAt),
		});
	}
	return [...agents.values()];
}

/** Open rows the issue sources pulled: they show as issues, not items. */
export function isPulled(item: ServerItem): boolean {
	return (
		item.origin.type === "pull" &&
		(item.section === "new" || item.section === "triaged")
	);
}

/**
 * A pulled row as the Nieuw and Triaged rows show it; `sources` tells
 * whether its App can be changed.
 */
export function toTriageIssue(
	item: ServerItem,
	sources: Pick<SourceView, "id" | "fields">[] = [],
): TriageIssue {
	const sourceId =
		item.origin.type === "pull" ? item.origin.sourceId : undefined;
	const source = sources.find((s) => s.id === sourceId);
	const ref = item.refs.find((r) => r.kind === "issue") ?? item.refs[0];
	const provider = (ref?.provider ?? "linear") as Provider;
	const reason = unsureView(item.uncertainty);
	return {
		id: item.id,
		provider,
		externalId: ref?.externalId ?? item.id,
		url: ref?.url ?? "",
		title: item.title,
		reason: [item.issue?.state, providerName(provider)]
			.filter(Boolean)
			.join(" · "),
		scope: item.section === "new" ? "new" : "triaged",
		app: item.app,
		priority: item.issue?.priority,
		risk: item.tier,
		type: item.issue?.type,
		...(item.section === "triaged" && reason ? reason : {}),
		waitsOnUser: false,
		sourceId,
		appLocked: source ? !appEditable(source.fields) : undefined,
		typeLocked: source ? !groupEditable(source.fields, "type") : undefined,
		riskLocked: source ? !groupEditable(source.fields, "risk") : undefined,
		createdAt: item.waitingSince,
	};
}

export function toViewSource(row: ServerSources[number]): SourceView {
	return {
		id: row.id,
		connectionId: row.connectionId,
		name: row.name,
		enabled: row.enabled,
		section: row.section,
		filter: row.filter,
		unsure: row.unsure,
		fields: row.fields,
		lastSyncAt: row.lastSyncAt,
		// An unknown code still means the last sync failed.
		lastError: sourceErrorOf(row.lastError),
		lastCount: row.lastCount,
		lastUnsureCount: row.lastUnsureCount,
		openCount: row.openCount,
		createdAt: row.createdAt,
	};
}

export function toSnapshot(
	state: ServerState,
	dismissedFailures: string[],
	setupSecrets: SetupSecret[] = [],
): HelmSnapshot {
	const { connections } = state.connections;
	const sources = state.sources.map(toViewSource);
	const items = state.open.filter((item) => !isPulled(item)).map(toViewItem);
	const answered = state.answered.map((row) => toViewItem(row.item));
	const answers = state.answered
		.map((row) => toViewAnswer(row, connections))
		.filter((answer): answer is Answer => answer !== null);
	return {
		items,
		allItems: [...items, ...answered.filter((i) => i.status !== "open")],
		issues: state.open
			.filter(isPulled)
			.map((item) => toTriageIssue(item, sources)),
		sources,
		// Unasked issues and PR status come with the adapters (APP-1051).
		unasked: [],
		issuesProvider: connections.find((c) => c.kind === "issues")?.provider as
			| Provider
			| undefined,
		prStatus: {},
		answers,
		dismissedFailures,
		connections: connections.map((row) => toViewConnection(row, sources)),
		agents: toAgents([...state.open, ...state.answered.map((r) => r.item)]),
		routes: toViewRoutes(state.routes, connections),
		settings: toViewSettings(state.settings),
		devices: state.devices.map(
			(device): Device => ({
				id: device.id,
				name: device.name ?? device.installationId,
				lastSeenAt: device.lastSeenAt,
			}),
		),
		setup: Object.fromEntries(
			state.setup.map((proposal) => [proposal.itemId, proposal]),
		),
		setupSecrets,
		behalf: state.behalf.map(toBehalfAnswer),
	};
}

const OAUTH_PROVIDERS = ["linear", "github"] as const;
type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

/** Where an OAuth provider sends the user back (fixed with the OAuth apps). */
export function oauthRedirectUri(origin: string, provider: OAuthProvider) {
	return `${origin}/connections/${provider}/callback`;
}

type Id<T extends string> = string & { __tableName: T };

export function createConvexHelm(
	client: ConvexLike,
	options: { navigate?: (url: string) => void } = {},
): HelmApi {
	const navigate = options.navigate ?? ((url) => window.location.assign(url));
	const listeners = new Set<() => void>();
	let offline = false;
	let dismissed: string[] = [];
	let secrets: SetupSecret[] = [];
	let snapshot: HelmSnapshot | undefined;
	let state: ServerState | undefined;

	const watches = {
		// The whole inbox, up to the server's scan cap (500), not one page.
		open: client.watchQuery(api.items.listOpen, {
			limit: LIMITS.listPage * 5,
		}),
		answered: client.watchQuery(api.items.listAnswered, {}),
		settings: client.watchQuery(api.settings.get, {}),
		devices: client.watchQuery(api.devices.list, {}),
		connections: client.watchQuery(api.connections.list, {}),
		routes: client.watchQuery(api.routes.list, {}),
		sources: client.watchQuery(api.sources.list, {}),
		setup: client.watchQuery(api.setupProposals.list, {}),
		behalf: client.watchQuery(api.answers.listBehalf, {}),
	};

	const read = <T>(watch: { localQueryResult(): T | undefined }) => {
		try {
			return watch.localQueryResult();
		} catch {
			// A failed query (signed out, not invited) shows as still loading;
			// the app gate says why.
			return undefined;
		}
	};

	const rebuild = () => {
		const next = {
			open: read(watches.open),
			answered: read(watches.answered),
			settings: read(watches.settings),
			devices: read(watches.devices),
			connections: read(watches.connections),
			routes: read(watches.routes),
			sources: read(watches.sources),
			setup: read(watches.setup),
			// An extra, not a gate: a failing behalf query only hides the quiet row.
			behalf: read(watches.behalf) ?? [],
		};
		state = Object.values(next).every((value) => value !== undefined)
			? (next as ServerState)
			: undefined;
		snapshot = state ? toSnapshot(state, dismissed, secrets) : undefined;
		for (const listener of listeners) listener();
	};

	// One watch per item detail opened; the client shares the subscription.
	const setupWatches = new Map<
		string,
		ReturnType<typeof client.watchQuery<typeof api.setupProposals.forItem>>
	>();
	const setupWatch = (itemId: string) => {
		let watch = setupWatches.get(itemId);
		if (!watch) {
			watch = client.watchQuery(api.setupProposals.forItem, {
				itemId: itemId as Id<"items">,
			});
			setupWatches.set(itemId, watch);
		}
		return watch;
	};

	// The same for each item's notes without an answer (APP-1833).
	const noteWatches = new Map<
		string,
		ReturnType<typeof client.watchQuery<typeof api.notes.forItem>>
	>();
	const noteWatch = (itemId: string) => {
		let watch = noteWatches.get(itemId);
		if (!watch) {
			watch = client.watchQuery(api.notes.forItem, { itemId });
			noteWatches.set(itemId, watch);
		}
		return watch;
	};
	const reviewWatches = new Map<
		string,
		ReturnType<typeof client.watchQuery<typeof api.ruleReviews.forItem>>
	>();
	const reviewWatch = (itemId: string) => {
		let watch = reviewWatches.get(itemId);
		if (!watch) {
			watch = client.watchQuery(api.ruleReviews.forItem, {
				itemId: itemId as Id<"items">,
			});
			reviewWatches.set(itemId, watch);
		}
		return watch;
	};
	const decideReview = async (args: {
		itemId: string;
		itemVersion: number;
		decision: RuleReviewDecision;
		comment?: string;
		sessionToken?: string;
	}) => {
		const answer = await client.action(api.ruleReviews.decide, {
			...args,
			itemId: args.itemId as Id<"items">,
		});
		return answer.id;
	};

	let unsubscribers: (() => void)[] = [];
	const start = () => {
		unsubscribers = Object.values(watches).map((watch) =>
			watch.onUpdate(rebuild),
		);
		rebuild();
	};
	const stop = () => {
		for (const unsubscribe of unsubscribers) unsubscribe();
		unsubscribers = [];
	};

	const call = async <T>(run: () => Promise<T>): Promise<T> => {
		if (offline) fail("network");
		return await run();
	};

	const loaded = (): ServerState => {
		if (!state) fail("network");
		return state;
	};

	const openItem = (itemId: string) =>
		loaded().open.find((item) => item.id === itemId);

	// The rows the Namens jou filter last showed: its answers can be older
	// than the unfiltered page, and Reopen and Resend act on them too. Last,
	// the items an answer detail loads on its own (`watchItemAnswer`).
	let behalfRows: AnsweredRows = [];
	// Keyed per subscription, so one watch ending keeps another's row.
	const itemRows = new Map<object, AnswerRow>();
	const answerRow = (answerId: string) =>
		loaded().answered.find((row) => row.answer?.id === answerId) ??
		behalfRows.find((row) => row.answer?.id === answerId) ??
		[...itemRows.values()].find((row) => row.answer?.id === answerId);

	const saveSectionActions = async (
		section: SectionKey,
		change: (
			actions: ServerRoute["actions"],
			route: ServerRoute | undefined,
		) => ServerRoute["actions"],
	) => {
		const [route] = sectionRoutes(loaded().routes, section);
		await client.mutation(api.routes.save, {
			routeId: route?.id,
			name: route?.name ?? section,
			match: route?.match ?? { section },
			actions: change(route?.actions ?? [], route),
		});
	};

	const routeAction = (section: SectionKey, id: string) => {
		const [routeId, index] = id.split(":");
		const route = sectionRoutes(loaded().routes, section).find(
			(r) => r.id === routeId,
		);
		const position = Number(index);
		if (!route?.actions[position]) fail("notFound");
		return { route, position };
	};

	const startOAuth = async (provider: string) => {
		if (!(OAUTH_PROVIDERS as readonly string[]).includes(provider))
			fail("actionUnavailable");
		const { url } = await client.action(api.connections.oauthStart, {
			provider: provider as OAuthProvider,
			redirectUri: oauthRedirectUri(
				window.location.origin,
				provider as OAuthProvider,
			),
		});
		navigate(url);
		// The page leaves for the provider; the callback route finishes.
		return await new Promise<never>(() => undefined);
	};

	return {
		subscribe(listener) {
			if (listeners.size === 0) start();
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) stop();
			};
		},
		getSnapshot: () => snapshot,
		watchDelegation(listener) {
			const rules = client.watchQuery(api.delegation.list, {});
			const options = client.watchQuery(api.delegation.options, {});
			const refresh = () => {
				try {
					const rows = rules.localQueryResult();
					const choices = options.localQueryResult();
					if (rows && choices) listener({ rules: rows, ...choices });
				} catch {
					listener(null);
				}
			};
			const stopRules = rules.onUpdate(refresh);
			const stopOptions = options.onUpdate(refresh);
			refresh();
			return () => {
				stopRules();
				stopOptions();
			};
		},
		saveRule: (draft, sessionToken) =>
			call(async () => {
				await client.action(api.delegation.save, { ...draft, sessionToken });
			}),
		setRuleEnabled: ({ _id: id, updatedAt }, enabled, sessionToken) =>
			call(async () => {
				await client.action(api.delegation.setEnabled, {
					id,
					updatedAt,
					enabled,
					sessionToken,
				});
			}),
		removeRule: ({ _id: id }) =>
			call(async () => {
				await client.mutation(api.delegation.remove, { id });
			}),
		watchRuleAnswers(ruleId, listener) {
			const watch = client.watchQuery(api.delegation.recentAnswers, {
				id: ruleId as Id<"delegationRules">,
			});
			const refresh = () => {
				try {
					const rows = watch.localQueryResult();
					if (rows) listener(rows);
				} catch {
					listener(null);
				}
			};
			const stop = watch.onUpdate(refresh);
			refresh();
			return stop;
		},
		watchRuleStats(ruleId, tick, listener) {
			const watch = client.watchQuery(api.delegation.stats, {
				id: ruleId as Id<"delegationRules">,
				tick,
			});
			const refresh = () => {
				try {
					const stats = watch.localQueryResult();
					if (stats !== undefined) listener(stats);
				} catch {
					listener(null);
				}
			};
			const stop = watch.onUpdate(refresh);
			refresh();
			return stop;
		},
		getRuleReview: (itemId) => read(reviewWatch(itemId)),
		watchRuleReview: (itemId, listener) =>
			reviewWatch(itemId).onUpdate(listener),
		decideRuleReview: (args) =>
			call(async () => {
				await decideReview(args);
			}),
		setOffline(value) {
			offline = value;
		},

		watchBehalfAnswered(listener) {
			const watch = client.watchQuery(api.items.listAnswered, { behalf: true });
			const refresh = () => {
				try {
					const rows = watch.localQueryResult();
					if (!rows) return;
					behalfRows = rows;
					const connections = state?.connections.connections ?? [];
					listener(
						rows
							.map((row) => toViewAnswer(row, connections))
							.filter((answer): answer is Answer => answer !== null),
					);
				} catch {
					listener(null);
				}
			};
			const stopWatch = watch.onUpdate(refresh);
			refresh();
			return stopWatch;
		},
		watchItemAnswer(itemId, listener) {
			const watch = client.watchQuery(api.items.get, { itemId });
			const key = {};
			const refresh = () => {
				try {
					const result = watch.localQueryResult();
					if (!result) return;
					const row: AnswerRow = {
						item: result.item,
						answer: result.answer,
						deliveries: result.deliveries,
					};
					itemRows.set(key, row);
					listener(toViewAnswer(row, state?.connections.connections ?? []));
				} catch {
					itemRows.delete(key);
					listener(null);
				}
			};
			const stopWatch = watch.onUpdate(refresh);
			refresh();
			return () => {
				stopWatch();
				itemRows.delete(key);
			};
		},
		watchReversed(itemId, listener) {
			const watch = client.watchQuery(api.items.get, { itemId });
			const refresh = () => {
				try {
					const result = watch.localQueryResult();
					if (!result) return;
					const item = toViewItem(result.item);
					listener(
						(result.reversed ?? []).map((answer) =>
							toViewAnswerOf(answer, item),
						),
					);
				} catch {
					// A failed read keeps the history out; the answer itself still shows.
					listener([]);
				}
			};
			const stopWatch = watch.onUpdate(refresh);
			refresh();
			return stopWatch;
		},
		reverse: ({
			answerId,
			itemVersion,
			optionId,
			later,
			note,
			headSha,
			sessionToken,
		}) =>
			call(async () => {
				const row = loaded().behalf.find((r) => r.answer.id === answerId);
				const item = row?.item;
				const args = {
					answerId,
					// The version the user saw; the server refuses a changed item.
					itemVersion: itemVersion ?? item?.updatedAt ?? fail("itemChanged"),
					note: note?.trim() || undefined,
					...(later
						? { later: true }
						: {
								choiceIndex: optionIndex(optionId),
								headSha:
									headSha ??
									(item?.kind === "merge"
										? prHead(toViewItem(item))
										: undefined),
							}),
				};
				const signIn =
					!later &&
					(item?.kind === "merge" || item?.kind === "release" || sessionToken);
				if (signIn)
					await client.action(api.answers.reverseSignedIn, {
						...args,
						sessionToken: sessionToken ?? fail("recentSignInRequired"),
					});
				else await client.mutation(api.answers.reverse, args);
			}),

		answer: ({ itemId, optionId, note, sessionToken, itemVersion, headSha }) =>
			call(async () => {
				const item = openItem(itemId);
				if (!item) fail("itemClosed");
				if (item.kind === "ruleReview") {
					// From the item, not the review's watch: a queued send can run
					// after the detail closed. Helm writes the options in decision
					// order, with two only when the proposal is to turn it off.
					const decision = reviewDecisions({
						op: item.options.length === 2 ? "disable" : "widen",
					})[optionIndex(optionId)];
					if (!decision) fail("invalidOption");
					return decideReview({
						itemId: item.id,
						itemVersion: itemVersion ?? item.updatedAt,
						decision,
						comment: note?.trim() || undefined,
						sessionToken,
					});
				}
				if (item.kind === "setup") {
					const comment = note?.trim() || undefined;
					if (optionIndex(optionId) !== 0) {
						const answer = await client.mutation(api.setupProposals.reject, {
							itemId: item.id,
							comment,
						});
						return answer.id;
					}
					const result = await client.action(api.setupProposals.approve, {
						itemId: item.id,
						comment,
					});
					if (!result.applied)
						fail(result.reason === "itemClosed" ? "itemClosed" : "setupStale");
					secrets = [...secrets, ...result.secrets];
					rebuild();
					return item.id;
				}
				const args = {
					itemId: item.id,
					choiceIndex: optionIndex(optionId),
					// The version and head the user saw when choosing; the server
					// refuses a changed item or a moved head.
					itemVersion: itemVersion ?? item.updatedAt,
					comment: note?.trim() || undefined,
					headSha: headSha ?? prHead(item),
				};
				const answer =
					item.kind === "merge" || item.kind === "release"
						? await client.action(api.items.answerSignedIn, {
								...args,
								sessionToken: sessionToken ?? fail("recentSignInRequired"),
							})
						: await client.mutation(api.items.answer, args);
				return answer.id;
			}),

		// "Klopt" on a pulled issue answers its only option; the section's
		// route (a comment or label on the issue) takes it to the provider.
		answerIssue: ({ issueId }) =>
			call(async () => {
				const item = openItem(issueId);
				if (!item || !isPulled(item)) fail("itemClosed");
				await client.mutation(api.items.answer, {
					itemId: item.id,
					choiceIndex: 0,
					itemVersion: item.updatedAt,
				});
			}),
		// Triaged's field edits write to the issue, then the row (APP-1198).
		editIssue: ({ issueId, field, value }) =>
			call(async () => {
				const item = openItem(issueId);
				if (!item || !isPulled(item)) fail("itemClosed");
				await client.action(api.sources.editIssue, {
					itemId: item.id,
					field,
					value,
				});
			}),
		retryIssues: () =>
			call(async () => {
				await client.mutation(api.sources.syncNow, {});
			}),

		saveSource: ({ connectionId, sourceId, ...draft }) =>
			call(
				async () =>
					await client.mutation(api.sources.save, {
						...draft,
						connectionId: connectionId as Id<"connections">,
						sourceId: sourceId as Id<"sources"> | undefined,
					}),
			),
		removeSource: (sourceId) =>
			call(async () => {
				await client.mutation(api.sources.remove, {
					sourceId: sourceId as Id<"sources">,
				});
			}),
		testSource: ({ connectionId, ...rule }) =>
			call(
				async () =>
					await client.action(api.sources.test, {
						...rule,
						connectionId: connectionId as Id<"connections">,
					}),
			),
		sourceOptions: (connectionId) =>
			call(
				async () =>
					await client.action(api.sources.options, {
						connectionId: connectionId as Id<"connections">,
					}),
			),
		refPreview: async (ref) =>
			await client.action(api.refPreviews.get, {
				kind: ref.kind,
				url: ref.url,
			}),
		removeConnection: (connectionId) =>
			call(async () => {
				await client.mutation(api.connections.remove, {
					connectionId: connectionId as Id<"connections">,
				});
			}),

		dismissSetupSecret(connectionId) {
			secrets = secrets.filter((s) => s.connectionId !== connectionId);
			rebuild();
		},

		getSetup: (itemId) => read(setupWatch(itemId)),
		watchSetup: (itemId, listener) => setupWatch(itemId).onUpdate(listener),
		getNotes: (itemId) => read(noteWatch(itemId)),
		watchNotes: (itemId, listener) => noteWatch(itemId).onUpdate(listener),
		addNote: ({ itemId, text }) =>
			call(async () => {
				await client.mutation(api.notes.add, { itemId, text });
			}),

		reopen: (answerId) =>
			call(async () => {
				const row = answerRow(answerId);
				if (!row) fail("notFound");
				await client.mutation(api.items.reopen, { itemId: row.item.id });
			}),
		resend: (answerId) =>
			call(async () => {
				const row = answerRow(answerId);
				if (!row) fail("notFound");
				for (const delivery of row.deliveries)
					if (delivery.state === "failed")
						await client.mutation(api.deliveries.retry, {
							deliveryId: delivery.id,
						});
			}),
		dismissFailure: (answerId) =>
			call(async () => {
				dismissed = [...dismissed, answerId];
				rebuild();
			}),

		setNotification: (key, on) =>
			call(async () => {
				await client.mutation(
					api.settings.update,
					key === "unsure"
						? { notifyUnsure: on }
						: { notification: { section: key, enabled: on } },
				);
			}),
		setLiveActivity: (on) =>
			call(async () => {
				await client.mutation(api.settings.update, { liveActivity: on });
			}),
		setQuietHours: (quietHours) =>
			call(async () => {
				await client.mutation(api.settings.update, { quietHours });
			}),
		setT3Factory: (on) =>
			call(async () => {
				await client.mutation(api.settings.update, { t3Factory: on });
			}),
		setSectionHidden: (section, hidden) =>
			call(async () => {
				const rest = loaded().settings.hiddenSections.filter(
					(s) => s !== section,
				);
				await client.mutation(api.settings.update, {
					hiddenSections: hidden ? [...rest, section] : rest,
				});
			}),
		removeDevice: (id) =>
			call(async () => {
				await client.mutation(api.devices.remove, {
					deviceId: id as Id<"devices">,
				});
			}),
		exportPage: (args) =>
			call(async () => await client.query(api.account.exportPage, args)),
		deleteData: (args) =>
			call(async () => await client.action(api.account.deleteData, args)),

		connect: ({ provider }) => call(() => startOAuth(provider)),
		reconnect: (id) =>
			call(async () => {
				const connection = loaded().connections.connections.find(
					(c) => c.id === id,
				);
				if (!connection) fail("notFound");
				await startOAuth(connection.provider);
			}),
		addWebhook: ({ name, url }) =>
			call(async () => {
				const { secret } = await client.action(api.connections.createCallback, {
					name,
					url,
				});
				return { secret };
			}),
		revokeAgent: () => call(async () => fail("actionUnavailable")),

		saveTemplate: ({ section, actionId: id, template }) =>
			call(async () => {
				const { route, position } = routeAction(section, id);
				await client.mutation(api.routes.save, {
					routeId: route.id,
					name: route.name,
					match: route.match,
					actions: route.actions.map((action, index) =>
						index === position
							? { ...action, template: template as Record<Locale, string> }
							: action,
					),
				});
			}),
		addRouteAction: ({ section, type }) =>
			call(async () => {
				// Only callbacks are deliverable now; the server refuses the rest.
				const kind = type.startsWith("issue.")
					? "issues"
					: type.startsWith("error.")
						? "errors"
						: "callback";
				const connection = loaded().connections.connections.find(
					(c) => c.kind === kind && c.status !== "revoked",
				);
				if (!connection) fail("notFound");
				await saveSectionActions(section, (actions) => [
					...actions,
					{ type, connectionId: connection.id },
				]);
			}),
		removeRouteAction: ({ section, actionId: id }) =>
			call(async () => {
				const { route, position } = routeAction(section, id);
				await client.mutation(api.routes.save, {
					routeId: route.id,
					name: route.name,
					match: route.match,
					actions: route.actions.filter((_, index) => index !== position),
				});
			}),
		testRoute: () => call(async () => fail("actionUnavailable")),
	};
}
