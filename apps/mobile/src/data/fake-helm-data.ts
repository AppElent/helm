import { canReverse, isBehalf } from "@helm/core/behalf";
import type { ServerErrorCode } from "@helm/core/errors";
import type { Answer, Item } from "@helm/core/items";
import { demoPreview as fakePreview } from "@helm/core/ref-preview-demo";
import {
	countRuleWeeks,
	type RuleRecentAnswer,
	type RuleReviewDecision,
	type RuleReviewView,
	reviewDecisions,
	STATS_WEEKS,
	weeksUntil,
} from "@helm/core/rule-review";
import { SOURCE_MAX_ISSUES, type SourceView } from "@helm/core/sources";
import { useMemo, useSyncExternalStore } from "react";
import {
	FAKE_CATALOG,
	type FakeScenario,
	type FakeState,
	fakeState,
	fakeTestRows,
	type RuleRow,
} from "./fake-fixtures";
import type { BehalfEntry, HelmActions, HelmData, Rule } from "./helm-data";
import { addSetupSecrets } from "./setup-secrets";

/**
 * The typed fake behind `HelmData`, for development and simulator proofs
 * while APP-1048 builds the Convex functions. It keeps everything in memory:
 * an answer closes its item and its deliveries settle a moment later.
 */
const SETTLE_MS = 1_500;

/** The signed-in account in the fake: its setup secrets queue for this id. */
export const FAKE_USER_ID = "user_fake";

/** A failure shaped like a Convex `ConvexError({ code })`. */
function fakeError(code: ServerErrorCode): Error {
	return Object.assign(new Error(code), { data: { code } });
}

/** A filter with no field set: every open issue, more than Helm shows. */
function matchesEverything(filter: SourceView["filter"]): boolean {
	return Object.values(filter).every(
		(value) =>
			value === undefined || (Array.isArray(value) && value.length === 0),
	);
}

export type FakeHelmData = HelmData & {
	getState(): FakeState;
	/** Namens jou as `useBehalf` gives it, for use outside React. */
	getBehalf(): BehalfEntry[];
	/** The same actions `useActions` returns, for use outside React. */
	actions: HelmActions;
	/** Dev: swap the sample data (Instellingen › Voorbeelddata). */
	setScenario(scenario: FakeScenario): void;
};

export function createFakeHelmData(
	scenario: FakeScenario = "default",
	clock: () => number = Date.now,
	wait: (ms: number) => Promise<void> = (ms) =>
		new Promise((resolve) => setTimeout(resolve, ms)),
): FakeHelmData {
	let state = fakeState(clock(), scenario);
	const listeners = new Set<() => void>();
	let answerSeq = 0;
	let sourceSeq = 0;
	let ruleSeq = 0;

	const set = (next: (current: FakeState) => FakeState) => {
		state = next(state);
		for (const listener of listeners) listener();
	};
	const subscribe = (listener: () => void) => {
		listeners.add(listener);
		return () => listeners.delete(listener);
	};
	const use = <T>(select: (current: FakeState) => T): T =>
		useSyncExternalStore(subscribe, () => select(state));
	// Derived lists are cached per state, so the store's snapshot stays stable.
	const derived = <T>(compute: (current: FakeState) => T) => {
		const cache = new WeakMap<FakeState, T>();
		return (current: FakeState): T => {
			const hit = cache.get(current);
			if (hit !== undefined) return hit;
			const value = compute(current);
			cache.set(current, value);
			return value;
		};
	};
	/** As `answers.listBehalf`: the last 24 hours, newest first. */
	const behalfOf = derived((s): BehalfEntry[] => {
		const since = clock() - 24 * 3_600_000;
		const itemOf = (id: string) => s.items.find((item) => item.id === id);
		return [...s.answers, ...s.reversedAnswers]
			.filter((answer) => isBehalf(answer.via) && answer.at >= since)
			.sort((a, b) => b.at - a.at)
			.flatMap((answer) => {
				const item = itemOf(answer.itemId);
				if (!item) return [];
				return [
					{
						answer,
						item,
						// As the server: the item's current answer, once it replaced this
						// one; none while the item is open again.
						replacement:
							answer.reversed && item.status !== "open"
								? (s.answers.find((other) => other.itemId === answer.itemId) ??
									null)
								: null,
					},
				];
			});
	});
	const ruleAnswersOf = (s: FakeState, ruleId: string) =>
		[...s.answers, ...s.reversedAnswers]
			.filter((a) => a.rule?.id === ruleId)
			.sort((a, b) => b.at - a.at);
	const statsOf = derived(
		(s) =>
			new Map(
				s.rules.map((rule) => [
					rule._id as string,
					countRuleWeeks(
						ruleAnswersOf(s, rule._id).map((a) => ({
							at: a.at,
							reversed: Boolean(a.reversed),
						})),
						weeksUntil(clock(), undefined, STATS_WEEKS),
					),
				]),
			),
	);
	const recentOf = derived(
		(s) =>
			new Map(
				s.rules.map((rule) => [
					rule._id as string,
					ruleAnswersOf(s, rule._id)
						.slice(0, 5)
						.map(
							(a): RuleRecentAnswer => ({
								id: a.id,
								itemId: a.itemId,
								title: a.item.title,
								choice: a.choice,
								via: a.via,
								at: a.at,
								reversed: Boolean(a.reversed),
								replacement: a.reversed
									? s.answers.find((r) => r.reverses === a.id)?.choice
									: undefined,
							}),
						),
				]),
			),
	);
	const reviewsOf = derived(
		(s) =>
			new Map(
				Object.values(s.ruleReviews).map((review): [string, RuleReviewView] => {
					const rule = s.rules.find((r) => r._id === review.ruleId);
					return [
						review.itemId,
						{
							...review,
							rule: rule
								? { name: rule.name, enabled: rule.enabled, match: rule.match }
								: null,
							stale:
								review.state === "open" &&
								(!rule || rule.updatedAt !== review.ruleUpdatedAt),
						},
					];
				}),
			),
	);
	/** `ruleReviews.decide`: changes the rule and records the review's state. */
	const decideReview = (itemId: string, decision: RuleReviewDecision) => {
		const review = reviewsOf(state).get(itemId);
		if (review?.state !== "open") throw fakeError("itemClosed");
		const at = clock();
		const { proposal } = review;
		if (decision === "apply" && proposal.op !== "disable") {
			if (review.stale) throw fakeError("ruleReviewStale");
			set((s) => ({
				...s,
				rules: s.rules.map((r) =>
					r._id === review.ruleId
						? {
								...r,
								match: proposal.match,
								allowHighMerge:
									r.allowHighMerge &&
									proposal.match.maxTier === "high" &&
									proposal.match.sections.includes("merge"),
								updatedAt: at,
							}
						: r,
				),
			}));
		}
		if (decision === "disable")
			set((s) => ({
				...s,
				rules: s.rules.map((r) =>
					r._id === review.ruleId
						? { ...r, enabled: false, disabledAt: at, updatedAt: at }
						: r,
				),
			}));
		const next = {
			apply: "applied",
			keep: "kept",
			disable: "disabled",
		} as const;
		set((s) => ({
			...s,
			ruleReviews: {
				...s.ruleReviews,
				[itemId]: { ...review, state: next[decision], updatedAt: at },
			},
		}));
	};
	const reversedOf = derived((s) => {
		const byItem = new Map<string, Answer[]>();
		for (const answer of [...s.reversedAnswers].sort((a, b) => a.at - b.at))
			byItem.set(answer.itemId, [...(byItem.get(answer.itemId) ?? []), answer]);
		return byItem;
	});
	const NONE: Answer[] = [];
	const NONE_RECENT: RuleRecentAnswer[] = [];

	const updateItem = (id: string, patch: (item: Item) => Item) =>
		set((s) => ({
			...s,
			items: s.items.map((item) => (item.id === id ? patch(item) : item)),
		}));
	const updateAnswer = (id: string, patch: (answer: Answer) => Answer) =>
		set((s) => ({
			...s,
			answers: s.answers.map((answer) =>
				answer.id === id ? patch(answer) : answer,
			),
		}));

	/** The issues connection a source call targets, as the server checks it. */
	const issuesConnection = (connectionId: string) => {
		const connection = state.connections.connections.find(
			(candidate) =>
				candidate.id === connectionId && candidate.kind === "issues",
		);
		if (!connection) throw fakeError("notFound");
		return connection;
	};
	/** Talking to the provider: revoked or unreachable fail like Convex does. */
	const provider = (connectionId: string) => {
		const connection = issuesConnection(connectionId);
		if (connection.status === "revoked") throw fakeError("providerRevoked");
		if (state.unreachableProvider === connection.provider)
			throw fakeError("providerUnreachable");
		return connection;
	};

	const settle = (answerId: string) => {
		void wait(SETTLE_MS).then(() =>
			updateAnswer(answerId, (answer) => ({
				...answer,
				deliveries: answer.deliveries.map((delivery) =>
					delivery.state === "pending"
						? { ...delivery, state: "done", at: clock() }
						: delivery,
				),
			})),
		);
	};

	/** Approving adds the proposal's callbacks; rejecting changes nothing. */
	const applySetup = (itemId: string, approve: boolean, at: number) => {
		const proposal = state.setup[itemId];
		if (!proposal) return;
		if (approve && proposal.stale) throw fakeError("setupStale");
		const added = approve
			? proposal.change.connections.map((c, index) => ({
					id: `c_setup_${at}_${index}`,
					name: c.name,
					host: new URL(c.url).host,
					secret: `whsec_fake${at}${index}`,
				}))
			: [];
		set((s) => ({
			...s,
			connections: {
				...s.connections,
				connections: [
					...s.connections.connections,
					...added.map((c) => ({
						id: c.id,
						kind: "callback" as const,
						provider: "Webhook",
						account: c.name,
						status: "active" as const,
						secretLast4: c.secret.slice(-4),
					})),
				],
			},
			setup: {
				...s.setup,
				[itemId]: {
					...proposal,
					state: approve ? "applied" : "rejected",
					applied: approve
						? {
								connections: added.map((c) => ({
									id: c.id,
									name: c.name,
									secretHint: c.secret.slice(-4),
								})),
								routes: proposal.change.routes.map((op, index) =>
									op.op === "add"
										? { id: `route_${at}_${index}`, name: op.name }
										: {
												id: op.routeId,
												name:
													proposal.before.find((r) => r.routeId === op.routeId)
														?.name ?? "",
											},
								),
								at,
							}
						: undefined,
				},
			},
		}));
		addSetupSecrets(
			FAKE_USER_ID,
			added.map((c) => ({
				connectionId: c.id,
				name: c.name,
				host: c.host,
				secret: c.secret,
			})),
		);
	};

	let noteSeq = 0;
	const actions: HelmActions = {
		async addNote({ itemId, text }) {
			const item = state.items.find((candidate) => candidate.id === itemId);
			if (item?.status !== "open") throw new Error("Item is no longer open.");
			const body = text.trim();
			if (!body) throw new Error("A note needs text.");
			noteSeq += 1;
			const note = {
				id: `note_fake_${noteSeq}`,
				itemId,
				text: body,
				at: clock(),
				waiting: true,
			};
			set((s) => ({ ...s, notes: [...(s.notes ?? []), note] }));
		},
		async reverse(input) {
			const old = state.answers.find((answer) => answer.id === input.answerId);
			if (!old) throw fakeError("notFound");
			if (!canReverse(old, clock())) throw fakeError("reverseClosed");
			const item = state.items.find((candidate) => candidate.id === old.itemId);
			if (item?.status !== "answered") throw fakeError("reverseClosed");
			if (input.itemVersion !== item.version) throw fakeError("itemChanged");
			const reversed: Answer = { ...old, reversed: true };
			if (input.later) {
				set((s) => ({
					...s,
					items: s.items.map((candidate) =>
						candidate.id === item.id
							? { ...candidate, status: "open", version: candidate.version + 1 }
							: candidate,
					),
					answers: s.answers.filter((answer) => answer.id !== old.id),
					reversedAnswers: [...s.reversedAnswers, reversed],
				}));
				return;
			}
			const option = item.options[input.choiceIndex];
			if (!option || input.choiceIndex === old.choiceIndex)
				throw fakeError("invalidOption");
			answerSeq += 1;
			const answer: Answer = {
				id: `an_fake_${answerSeq}`,
				itemId: item.id,
				item: old.item,
				choice: option.label,
				choiceIndex: input.choiceIndex,
				via: input.confirmation ? "device" : "app",
				reverses: old.id,
				note: input.note,
				headSha: input.headSha,
				at: clock(),
				deliveries: [
					{
						id: `d_fake_${answerSeq}`,
						action: "callback.notify",
						target: item.origin.type === "mcp" ? item.origin.client : "Helm",
						state: "pending",
					},
				],
			};
			set((s) => ({
				...s,
				answers: [
					answer,
					...s.answers.filter((candidate) => candidate.id !== old.id),
				],
				reversedAnswers: [...s.reversedAnswers, reversed],
			}));
			settle(answer.id);
		},
		async answer(input) {
			const item = state.items.find(
				(candidate) => candidate.id === input.itemId,
			);
			if (item?.status !== "open") throw new Error("Item is no longer open.");
			const at = clock();
			if (item.kind === "setup")
				applySetup(item.id, input.choiceIndex === 0, at);
			if (item.kind === "ruleReview") {
				const review = reviewsOf(state).get(item.id);
				const decision =
					review && reviewDecisions(review.proposal)[input.choiceIndex];
				if (!decision) throw fakeError("invalidOption");
				decideReview(item.id, decision);
			}
			answerSeq += 1;
			const answer: Answer = {
				id: `an_fake_${answerSeq}`,
				itemId: item.id,
				item: {
					title: item.title,
					displayId: item.displayId,
					refs: item.refs,
					section: item.section,
					kind: item.kind,
					app: item.app,
					options: item.options,
					recommended: item.recommended,
					version: item.version,
					createdAt: item.createdAt,
				},
				choice: item.options[input.choiceIndex]?.label ?? "",
				choiceIndex: input.choiceIndex,
				via: input.confirmation ? "device" : "app",
				note: input.note,
				headSha: input.headSha,
				at,
				deliveries: [
					{
						id: `d_fake_${answerSeq}`,
						action: "issue.comment",
						target: item.displayId,
						state: "pending",
					},
				],
			};
			set((s) => ({
				...s,
				items: s.items.map((candidate) =>
					candidate.id === item.id
						? { ...candidate, status: "answered" }
						: candidate,
				),
				answers: [answer, ...s.answers],
			}));
			settle(answer.id);
		},
		async reopen(answerId) {
			const answer = state.answers.find(
				(candidate) => candidate.id === answerId,
			);
			if (!answer) throw new Error(`No answer ${answerId}.`);
			if (!state.items.some((item) => item.id === answer.itemId))
				throw new Error(`No item ${answer.itemId}.`);
			// As the server: reopening withdraws the answer. One on the user's
			// behalf whose delivery failed counts as reversed.
			const reversed =
				isBehalf(answer.via) &&
				answer.deliveries.some((delivery) => delivery.state === "failed");
			set((s) => ({
				...s,
				items: s.items.map((item) =>
					item.id === answer.itemId
						? { ...item, status: "open", createdAt: clock() }
						: item,
				),
				answers: s.answers.filter((other) => other.id !== answer.id),
				reversedAnswers: reversed
					? [...s.reversedAnswers, { ...answer, reversed: true }]
					: s.reversedAnswers,
			}));
		},
		async resend(answerId) {
			updateAnswer(answerId, (answer) => ({
				...answer,
				deliveries: answer.deliveries.map((delivery) =>
					delivery.state === "failed"
						? { ...delivery, state: "pending", lastError: undefined }
						: delivery,
				),
			}));
			settle(answerId);
		},
		async updateTriage(itemId, fields) {
			const { app, ...triage } = fields;
			updateItem(itemId, (item) => ({
				...item,
				app: app ?? item.app,
				triage: { ...item.triage, ...triage },
			}));
		},
		async saveSettings(patch) {
			set((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
		},
		async registerDevice(registration) {
			set((s) => ({
				...s,
				devices: s.devices.map((device) =>
					device.current
						? { ...device, name: registration.name, lastSeenAt: clock() }
						: device,
				),
			}));
		},
		async setLiveActivityToken() {},
		async removeDevice(installationId) {
			set((s) => ({
				...s,
				devices: s.devices.filter(
					(device) => device.installationId !== installationId,
				),
			}));
		},
		async saveLocale() {},
		async tryRoute() {
			await wait(SETTLE_MS / 2);
		},
		async saveSource({ sourceId, connectionId, ...draft }) {
			issuesConnection(connectionId);
			const name = draft.name.trim();
			if (!name) throw fakeError("invalidInput");
			const rule = {
				...draft,
				name,
				unsure: draft.section === "triaged" ? draft.unsure : undefined,
			};
			if (sourceId) {
				const current = state.sources.find((source) => source.id === sourceId);
				if (!current) throw fakeError("notFound");
				set((s) => ({
					...s,
					sources: s.sources.map((source) =>
						source.id === sourceId
							? {
									...source,
									...rule,
									openCount: rule.enabled ? source.openCount : 0,
								}
							: source,
					),
				}));
				return sourceId;
			}
			sourceSeq += 1;
			const id = `src_fake_${sourceSeq}`;
			set((s) => ({
				...s,
				sources: [
					...s.sources,
					{ ...rule, id, connectionId, openCount: 0, createdAt: clock() },
				],
			}));
			return id;
		},
		async removeSource(sourceId) {
			if (!state.sources.some((source) => source.id === sourceId))
				throw fakeError("notFound");
			set((s) => ({
				...s,
				sources: s.sources.filter((source) => source.id !== sourceId),
			}));
		},
		async testSource({ connectionId, section, filter, unsure }) {
			provider(connectionId);
			// A label nobody uses: the "Geen issues passen" state.
			if (filter.labels?.includes("lbl_blocked"))
				return { total: 0, unsure: 0, rows: [] };
			const hasUnsure =
				section === "triaged" &&
				Boolean(unsure?.labels?.length || unsure?.missing?.length);
			const rows = fakeTestRows(clock(), hasUnsure);
			const total = matchesEverything(filter) ? SOURCE_MAX_ISSUES + 140 : 31;
			return { total, unsure: hasUnsure ? 2 : 0, rows };
		},
		async sourceOptions(connectionId) {
			provider(connectionId);
			return FAKE_CATALOG;
		},
		async refPreview(ref) {
			return fakePreview(ref);
		},
		async syncNow() {
			// A sync fails again while the provider is down or access is revoked.
			const reachable = (connectionId: string) => {
				try {
					provider(connectionId);
					return true;
				} catch {
					return false;
				}
			};
			set((s) => ({
				...s,
				sources: s.sources.map((source) =>
					source.enabled && reachable(source.connectionId)
						? { ...source, lastSyncAt: clock(), lastError: undefined }
						: source,
				),
			}));
		},
		async removeConnection(connectionId) {
			if (!state.connections.connections.some((c) => c.id === connectionId))
				throw fakeError("notFound");
			set((s) => ({
				...s,
				connections: {
					...s.connections,
					connections: s.connections.connections.filter(
						(connection) => connection.id !== connectionId,
					),
				},
				sources: s.sources.filter(
					(source) => source.connectionId !== connectionId,
				),
			}));
		},
		async saveRule({ id, name, match, allowHighMerge, answerer }) {
			if (
				state.rules.some(
					(r) => r.name.toLowerCase() === name.toLowerCase() && r._id !== id,
				)
			)
				throw fakeError("nameTaken");
			const current = state.rules.find((r) => r._id === id);
			const rule: RuleRow = {
				enabled: true,
				createdAt: clock(),
				...current,
				_id: id ?? (`rule_${++ruleSeq}` as Rule["_id"]),
				updatedAt: clock(),
				name,
				answerer,
				match,
				allowHighMerge,
			};
			set((s) => ({
				...s,
				rules: id
					? s.rules.map((r) => (r._id === id ? rule : r))
					: [...s.rules, rule],
			}));
			return true;
		},
		async enableRule(rule, enabled) {
			set((s) => ({
				...s,
				rules: s.rules.map((r) =>
					r._id === rule._id
						? {
								...r,
								enabled,
								updatedAt: clock(),
								disabledAt: enabled ? undefined : clock(),
							}
						: r,
				),
			}));
		},
		async decideRuleReview({ itemId, decision }) {
			decideReview(itemId, decision);
			const item = state.items.find((i) => i.id === itemId);
			if (item)
				set((s) => ({
					...s,
					items: s.items.map((i) =>
						i.id === itemId ? { ...i, status: "answered" } : i,
					),
				}));
			return true;
		},
		async removeRule(id) {
			set((s) => ({
				...s,
				rules: s.rules.filter((r) => r._id !== id),
				answers: s.answers.map((a) =>
					a.rule?.id === id ? { ...a, rule: undefined } : a,
				),
			}));
		},
	};

	return {
		getState: () => state,
		getBehalf: () => behalfOf(state),
		actions,
		setScenario: (next) => set(() => fakeState(clock(), next)),
		useItems: () => use((s) => s.items),
		// The fake keeps answered items in `items`; useItem reads closed ones here.
		useClosedItems: () => use((s) => s.items),
		useAnswers: () => use((s) => s.answers),
		useBehalf: () => use(behalfOf),
		useItemAnswer: (itemId) =>
			use((s) =>
				itemId
					? (s.answers.find(
							(answer) =>
								answer.itemId === itemId &&
								s.items.find((item) => item.id === itemId)?.status !== "open",
						) ?? null)
					: null,
			),
		useReversed: (itemId) => use((s) => reversedOf(s).get(itemId) ?? NONE),
		useSettings: () => use((s) => s.settings),
		useDevices: () => use((s) => s.devices),
		useConnections: () => use((s) => s.connections),
		useRules: () => use((s) => s.rules),
		useRuleAnswers: (ruleId) =>
			use((s) => recentOf(s).get(ruleId) ?? NONE_RECENT),
		useRuleStats: (ruleId) => use((s) => statsOf(s).get(ruleId)),
		useRuleReview: (item) =>
			use((s) =>
				item.kind === "ruleReview" ? (reviewsOf(s).get(item.id) ?? null) : null,
			),
		useRuleOptions: () => ({
			agents: use((s) => s.connections.agents).map(({ id, name }) => ({
				clientId: id,
				name,
			})),
			apps: [
				...new Set(
					use((s) => s.items).flatMap((item) => (item.app ? [item.app] : [])),
				),
			],
		}),
		useRoutes: () => use((s) => s.routes),
		useSources: () => use((s) => s.sources),
		useUnreachableProvider: () => use((s) => s.unreachableProvider),
		useSetupProposal: (item) => use((s) => s.setup[item.id] ?? null),
		useItemNotes: (itemId) => {
			const notes = use((s) => s.notes);
			return useMemo(
				() => (notes ?? []).filter((note) => note.itemId === itemId),
				[notes, itemId],
			);
		},
		useActions: () => actions,
	};
}
