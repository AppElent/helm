import { canReverse, isBehalf } from "@helm/core/behalf";
import { needsRecentSignIn, RECENT_SIGN_IN_MINUTES } from "@helm/core/inbox";
import { REVERSE_WINDOW_MS } from "@helm/core/model";
import { demoPreview } from "@helm/core/ref-preview-demo";
import {
	addsSensitive,
	type RuleReviewDecision,
	reviewDecisions,
	STATS_WEEKS,
	weeksUntil,
} from "@helm/core/rule-review";
import type { SetupSecret } from "@helm/core/setup";
import {
	SOURCE_MAX_ISSUES,
	type SourceCatalog,
	type SourceFilter,
	type SourceView,
	unsureCode,
} from "@helm/core/sources";
import type {
	Answer,
	Connection,
	ConnectionKind,
	Delivery,
	ItemNote,
	Provider,
	RouteActionType,
	SectionKey,
	Settings,
	TriageField,
	TriageIssue,
} from "@helm/core/view";
import type {
	BehalfAnswer,
	HelmApi,
	HelmSnapshot,
	Rule,
	RuleRecentAnswer,
	RuleStats,
} from "./api";
import type { HelmState, RuleRow } from "./seed";

type Options = {
	/** Simulated round trip, so pending states show. 0 in tests. */
	latencyMs?: number;
	/** When deliveries settle after an answer. */
	deliveryMs?: number;
	now?: () => number;
};

const NO_NOTES: ItemNote[] = [];

/** A failure shaped like a ConvexError, so the UI handles both the same way. */
function fail(code: string): never {
	throw Object.assign(new Error(code), { data: { code } });
}

/**
 * The in-memory stand-in for the Convex backend (APP-1048), behind the same
 * `HelmApi` the app uses. It enforces the main server rules: an item answers
 * once, merge and release need a recent sign-in, a merge is refused when the
 * PR head moved. It has no item versions. Nothing leaves the browser.
 */
export function createFakeHelm(
	initial: HelmState,
	options: Options = {},
): HelmApi {
	const latency = options.latencyMs ?? 250;
	const deliveryMs = options.deliveryMs ?? 2500;
	const now = options.now ?? Date.now;
	let state = initial;
	let rules: RuleRow[] = initial.rules ?? [];
	let nextRule = 0;
	let offline = false;
	let snapshot: HelmSnapshot = toSnapshot(state, [], now());
	const listeners = new Set<() => void>();

	let secrets: SetupSecret[] = [];
	let notesCache: {
		source: ItemNote[];
		byItem: Record<string, ItemNote[]>;
	} = { source: NO_NOTES, byItem: {} };
	/** `getRuleReview` must return the same object until something changes. */
	const reviewCache = new Map<string, ReturnType<typeof reviewOf>>();
	const set = (next: HelmState) => {
		state = next;
		reviewCache.clear();
		snapshot = toSnapshot(state, secrets, now());
		for (const listener of listeners) listener();
	};

	/** Approving adds the proposal's callbacks; the routes are the demo's. */
	const applySetup = (itemId: string, approve: boolean, at: number) => {
		const proposal = state.setup.find((p) => p.itemId === itemId);
		if (!proposal) return;
		const added = approve
			? proposal.change.connections.map((c, i) => {
					const secret = `whsec_${randomToken(32)}`;
					return {
						connection: {
							id: `c-setup-${at}-${i}`,
							kind: "callback" as const,
							provider: "webhook" as const,
							account: c.name,
							status: "active" as const,
							secretLast4: secret.slice(-4),
							sources: [],
						},
						secret,
						host: new URL(c.url).host,
					};
				})
			: [];
		secrets = [
			...secrets,
			...added.map(({ connection, secret, host }) => ({
				connectionId: connection.id,
				name: connection.account,
				host,
				secret,
			})),
		];
		state = {
			...state,
			connections: [
				...state.connections,
				...added.map(({ connection }) => connection),
			],
			setup: state.setup.map((p) =>
				p.itemId === itemId
					? {
							...p,
							state: approve ? "applied" : "rejected",
							applied: approve
								? {
										connections: added.map(({ connection }) => ({
											id: connection.id,
											name: connection.account,
											secretHint: connection.secretLast4,
										})),
										routes: [],
										at,
									}
								: undefined,
						}
					: p,
			),
		};
	};

	const call = async <T>(run: () => T): Promise<T> => {
		if (latency) await new Promise((resolve) => setTimeout(resolve, latency));
		if (offline) fail("network");
		return run();
	};

	const deliveriesFor = (section: SectionKey, at: number): Delivery[] =>
		(state.routes.find((r) => r.section === section)?.actions ?? []).map(
			(action) => ({
				id: `${action.id}-${at}`,
				action: action.type,
				provider: action.provider,
				target: action.target ?? providerName(action.provider),
				state: "pending",
				at,
			}),
		);

	const settleLater = (answerId: string) => {
		setTimeout(() => {
			set({
				...state,
				answers: state.answers.map((a) =>
					a.id === answerId
						? {
								...a,
								deliveries: a.deliveries.map((d) =>
									d.state === "pending"
										? { ...d, state: "done", at: now() }
										: d,
								),
							}
						: a,
				),
			});
		}, deliveryMs);
	};

	/** Every answer a rule gave, reversed ones included. */
	const ruleAnswers = (ruleId: string) =>
		[...state.answers, ...(state.reversedAnswers ?? [])]
			.filter((a) => a.rule?.id === ruleId)
			.sort((a, b) => b.at - a.at);

	/** Counted like the server: in the owner's weeks, a reversal in its answer's week. */
	const statsOf = (ruleId: string): RuleStats => {
		const answers = ruleAnswers(ruleId);
		const weeks = weeksUntil(now(), undefined, STATS_WEEKS).map((week) => {
			const inWeek = answers.filter(
				(a) => a.at >= week.start && a.at < week.end,
			);
			return {
				label: week.label,
				start: week.start,
				answered: inWeek.length,
				reversed: inWeek.filter((a) => a.reversed).length,
			};
		});
		return {
			weeks,
			answered: weeks.reduce((n, w) => n + w.answered, 0),
			reversed: weeks.reduce((n, w) => n + w.reversed, 0),
			capped: false,
		};
	};
	const withStats = (rule: RuleRow): Rule => ({
		...rule,
		stats: statsOf(rule._id),
	});

	const reviewOf = (itemId: string) => {
		const review = state.ruleReviews?.find((r) => r.itemId === itemId);
		if (!review) return null;
		const rule = rules.find((r) => r._id === review.ruleId);
		return {
			...review,
			rule: rule
				? { name: rule.name, enabled: rule.enabled, match: rule.match }
				: null,
			stale:
				review.state === "open" &&
				(!rule || rule.updatedAt !== review.ruleUpdatedAt),
		};
	};

	/** `ruleReviews.decide`: changes the rule, closes the item, records the answer. */
	const decideReview = (
		itemId: string,
		decision: RuleReviewDecision,
		note: string | undefined,
		confirmed: boolean,
	) => {
		const item = state.items.find((i) => i.id === itemId);
		const review = reviewOf(itemId);
		if (!item || !review) fail("notFound");
		if (item.status !== "open" || review.state !== "open") fail("itemClosed");
		if (!review.rule) fail("notFound");
		const at = now();
		const { proposal } = review;
		if (decision === "apply") {
			if (proposal.op === "disable") fail("invalidOption");
			if (review.stale) fail("ruleReviewStale");
			if (addsSensitive(review.before, proposal.match) && !confirmed)
				fail("recentSignInRequired");
			rules = rules.map((r) =>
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
			);
		}
		if (decision === "disable")
			rules = rules.map((r) =>
				r._id === review.ruleId
					? { ...r, enabled: false, disabledAt: at, updatedAt: at }
					: r,
			);
		const index = reviewDecisions(proposal).indexOf(decision);
		const option = item.options[index];
		if (!option) fail("invalidOption");
		const answer: Answer = {
			id: `ans-${item.id}-${at}`,
			itemId,
			item: {
				title: item.title,
				section: item.section,
				app: item.app,
				refs: item.refs,
				options: item.options,
			},
			choice: option.label,
			choiceIndex: index,
			note: note?.trim() || undefined,
			at,
			deliveries: [],
		};
		const states = {
			apply: "applied",
			keep: "kept",
			disable: "disabled",
		} as const;
		set({
			...state,
			items: state.items.map((i) =>
				i.id === itemId ? { ...i, status: "answered" } : i,
			),
			answers: [answer, ...state.answers],
			ruleReviews: state.ruleReviews?.map((r) =>
				r.itemId === itemId
					? { ...r, state: states[decision], updatedAt: at }
					: r,
			),
		});
		return answer.id;
	};

	const patchIssue = (id: string, patch: Partial<TriageIssue>) =>
		set({
			...state,
			issues: state.issues.map((i) => (i.id === id ? { ...i, ...patch } : i)),
		});

	const allSources = () => state.connections.flatMap((c) => c.sources);

	const setSources = (
		connectionId: string,
		change: (sources: SourceView[]) => SourceView[],
	) =>
		set({
			...state,
			connections: state.connections.map((c) =>
				c.id === connectionId ? { ...c, sources: change(c.sources) } : c,
			),
		});

	const issuesConnection = (connectionId: string) => {
		const connection = state.connections.find((c) => c.id === connectionId);
		if (!connection || connection.kind !== "issues") fail("notFound");
		if (connection.status === "revoked") fail("providerRevoked");
		return connection;
	};

	const patchSettings = (patch: Partial<Settings>) =>
		set({ ...state, settings: { ...state.settings, ...patch } });

	return {
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		getSnapshot: () => snapshot,
		watchDelegation(listener) {
			const refresh = () =>
				listener({
					rules: rules.map(withStats),
					agents: state.agents.map(({ id, client }) => ({
						clientId: id,
						name: client,
					})),
					apps: [
						...new Set(
							state.items.flatMap((item) => (item.app ? [item.app] : [])),
						),
					],
				});
			listeners.add(refresh);
			refresh();
			return () => listeners.delete(refresh);
		},
		saveRule: ({ id, updatedAt, ...draft }) =>
			call(() => {
				if (rules.some((rule) => rule.name === draft.name && rule._id !== id))
					fail("nameTaken");
				const at = now();
				if (id)
					rules = rules.map((rule) =>
						rule._id === id ? { ...rule, ...draft, updatedAt: at } : rule,
					);
				else
					rules = [
						...rules,
						{
							...draft,
							_id: String(++nextRule) as Rule["_id"],
							enabled: true,
							createdAt: at,
							updatedAt: at,
						},
					];
				set(state);
			}),
		setRuleEnabled: ({ _id }, enabled) =>
			call(() => {
				const at = now();
				rules = rules.map((rule) =>
					rule._id === _id
						? {
								...rule,
								enabled,
								disabledAt: enabled ? undefined : at,
								updatedAt: at,
							}
						: rule,
				);
				set(state);
			}),
		removeRule: ({ _id }) =>
			call(() => {
				rules = rules.filter((rule) => rule._id !== _id);
				set(state);
			}),
		watchRuleAnswers(ruleId, listener) {
			const refresh = () =>
				listener(
					ruleAnswers(ruleId)
						.slice(0, 5)
						.map((a): RuleRecentAnswer => {
							const replacement = a.reversed
								? state.answers.find((r) => r.reverses === a.id)
								: undefined;
							return {
								id: a.id,
								itemId: a.itemId,
								title: a.item.title,
								choice: a.choice,
								via: a.via,
								at: a.at,
								reversed: Boolean(a.reversed),
								replacement: replacement?.choice,
							};
						}),
				);
			listeners.add(refresh);
			refresh();
			return () => listeners.delete(refresh);
		},
		getRuleReview: (itemId) => {
			if (!reviewCache.has(itemId)) reviewCache.set(itemId, reviewOf(itemId));
			return reviewCache.get(itemId) ?? null;
		},
		watchRuleReview: (_itemId, listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		decideRuleReview: ({ itemId, decision, sessionToken }) =>
			call(() => {
				decideReview(itemId, decision, undefined, Boolean(sessionToken));
			}),
		setOffline(value) {
			offline = value;
		},

		watchBehalfAnswered(listener) {
			const refresh = () => {
				const once = new Set(
					[...state.answers, ...(state.reversedAnswers ?? [])]
						.filter((a) => isBehalf(a.via))
						.map((a) => a.itemId),
				);
				listener(state.answers.filter((a) => once.has(a.itemId)));
			};
			listeners.add(refresh);
			refresh();
			return () => listeners.delete(refresh);
		},
		watchItemAnswer(itemId, listener) {
			const refresh = () =>
				listener(state.answers.find((a) => a.itemId === itemId) ?? null);
			listeners.add(refresh);
			refresh();
			return () => listeners.delete(refresh);
		},
		watchReversed(itemId, listener) {
			const refresh = () =>
				listener(
					(state.reversedAnswers ?? [])
						.filter((a) => a.itemId === itemId)
						.sort((a, b) => a.at - b.at),
				);
			listeners.add(refresh);
			refresh();
			return () => listeners.delete(refresh);
		},
		reverse: ({ answerId, optionId, later, note, sessionToken }) =>
			call(() => {
				const old = state.answers.find((a) => a.id === answerId);
				if (!old) fail("notFound");
				const at = now();
				if (!canReverse(old, at)) fail("reverseClosed");
				const item = state.items.find((i) => i.id === old.itemId);
				if (!item || item.status !== "answered") fail("reverseClosed");
				const reversed: Answer = {
					...old,
					reversed: true,
					deliveries: old.deliveries.map((d) =>
						d.state === "pending" ? { ...d, state: "failed" } : d,
					),
				};
				const rest = state.answers.filter((a) => a.id !== answerId);
				const reversedAnswers = [...(state.reversedAnswers ?? []), reversed];
				if (later) {
					set({
						...state,
						items: state.items.map((i) =>
							i.id === item.id ? { ...i, status: "open" } : i,
						),
						answers: rest,
						reversedAnswers,
					});
					return;
				}
				const option = item.options.find((o) => o.id === optionId);
				if (!option || item.options.indexOf(option) === old.choiceIndex)
					fail("invalidOption");
				if (needsRecentSignIn(item.section) && !sessionToken)
					fail("recentSignInRequired");
				const answer: Answer = {
					id: `ans-${item.id}-${at}`,
					itemId: item.id,
					item: old.item,
					via: "app",
					reverses: old.id,
					choice: option.label,
					choiceIndex: item.options.indexOf(option),
					note: note?.trim() || undefined,
					at,
					deliveries: deliveriesFor(item.section, at),
				};
				set({ ...state, answers: [answer, ...rest], reversedAnswers });
				settleLater(answer.id);
			}),

		answer: ({ itemId, optionId, note, recentSignInAt }) =>
			call(() => {
				const item = state.items.find((i) => i.id === itemId);
				if (!item) fail("notFound");
				if (item.status !== "open") fail("itemClosed");
				const option = item.options.find((o) => o.id === optionId);
				if (!option) fail("notFound");
				if (item.kind === "ruleReview") {
					const review = reviewOf(itemId);
					const decision =
						review &&
						reviewDecisions(review.proposal)[item.options.indexOf(option)];
					if (!decision) fail("invalidOption");
					return decideReview(itemId, decision, note, false);
				}
				const at = now();
				if (item.kind === "setup") {
					const approve = item.options[0]?.id === optionId;
					const proposal = state.setup.find((p) => p.itemId === itemId);
					if (approve && proposal?.stale) fail("setupStale");
					applySetup(itemId, approve, at);
				}
				if (
					needsRecentSignIn(item.section) &&
					(!recentSignInAt ||
						at - recentSignInAt > RECENT_SIGN_IN_MINUTES * 60_000)
				)
					fail("recentSignInRequired");
				const pr = item.refs.find((r) => r.kind === "pr");
				const live = state.prStatus[item.id];
				if (
					item.kind === "merge" &&
					optionId === item.recommended &&
					pr?.headSha &&
					live &&
					live.head !== pr.headSha
				)
					fail("headMoved");
				const answer: Answer = {
					id: `ans-${item.id}-${at}`,
					itemId,
					item: {
						title: item.title,
						section: item.section,
						app: item.app,
						refs: item.refs,
						options: item.options,
					},
					choice: option.label,
					choiceIndex: item.options.indexOf(option),
					note: note?.trim() || undefined,
					// Only a merge approval is pinned to the head it was given on.
					headSha:
						item.kind === "merge" && optionId === item.recommended
							? pr?.headSha
							: undefined,
					at,
					deliveries: deliveriesFor(item.section, at),
				};
				set({
					...state,
					items: state.items.map((i) =>
						i.id === itemId ? { ...i, status: "answered" } : i,
					),
					answers: [answer, ...state.answers],
				});
				settleLater(answer.id);
				return answer.id;
			}),

		answerIssue: ({ issueId }) =>
			call(() => {
				const issue = state.issues.find((i) => i.id === issueId);
				if (!issue) fail("notFound");
				// Confirming the triage writes to the issue and takes it out of
				// Nieuw and the Twijfel segment.
				patchIssue(issueId, {
					unsure: undefined,
					waitsOnUser: false,
					scope: "triaged",
				});
			}),

		editIssue: ({ issueId, field, value }) =>
			call(() => {
				if (!state.issues.some((i) => i.id === issueId)) fail("notFound");
				patchIssue(issueId, { [field satisfies TriageField]: value });
			}),

		saveSource: ({ connectionId, sourceId, ...draft }) =>
			call(() => {
				issuesConnection(connectionId);
				if (!draft.name.trim()) fail("invalidInput");
				const at = now();
				const existing = allSources().find((x) => x.id === sourceId);
				const source: SourceView = {
					...existing,
					...draft,
					name: draft.name.trim(),
					unsure: draft.section === "triaged" ? draft.unsure : undefined,
					id: existing?.id ?? `s-${at}`,
					connectionId,
					lastSyncAt: at,
					lastError: undefined,
					lastCount: existing?.lastCount ?? 0,
					openCount: existing?.openCount ?? 0,
					createdAt: existing?.createdAt ?? at,
				};
				setSources(connectionId, (sources) =>
					existing
						? sources.map((x) => (x.id === source.id ? source : x))
						: [...sources, source],
				);
				return source.id;
			}),
		removeSource: (sourceId) =>
			call(() => {
				const source = allSources().find((x) => x.id === sourceId);
				if (!source) fail("notFound");
				setSources(source.connectionId, (sources) =>
					sources.filter((x) => x.id !== sourceId),
				);
				set({
					...state,
					issues: state.issues.filter((i) => i.sourceId !== sourceId),
				});
			}),
		testSource: ({ connectionId, section, filter, unsure }) =>
			call(() => {
				issuesConnection(connectionId);
				const matching = state.issues.filter((i) => i.scope === section);
				const total = isBroad(filter) ? 1240 : matching.length;
				const rows = matching.slice(0, 5).map((issue) => ({
					key: issue.externalId,
					title: issue.title,
					url: issue.url,
					app: issue.app,
					tier: issue.risk,
					priority: issue.priority,
					type: issue.type,
					state: issue.reason.split(" · ")[0],
					uncertainty:
						section === "triaged" &&
						unsure?.missing?.includes("priority") &&
						!issue.priority
							? unsureCode({ type: "missing", field: "priority" })
							: undefined,
					createdAt: issue.createdAt,
				}));
				return {
					total,
					unsure: Math.min(
						rows.filter((r) => r.uncertainty).length,
						SOURCE_MAX_ISSUES,
					),
					rows: rows.sort(
						(a, b) =>
							Number(Boolean(b.uncertainty)) - Number(Boolean(a.uncertainty)),
					),
				};
			}),
		sourceOptions: (connectionId) =>
			call(() => {
				issuesConnection(connectionId);
				return FAKE_CATALOG;
			}),
		refPreview: async (ref) => demoPreview(ref),
		removeConnection: (connectionId) =>
			call(() => {
				const connection = state.connections.find((c) => c.id === connectionId);
				if (!connection) fail("notFound");
				const ids = new Set(connection.sources.map((x) => x.id));
				set({
					...state,
					connections: state.connections.filter((c) => c.id !== connectionId),
					issues: state.issues.filter(
						(i) => !i.sourceId || !ids.has(i.sourceId),
					),
				});
			}),
		retryIssues: () =>
			call(() => {
				set({ ...state, issuesReachable: true });
			}),

		reopen: (answerId) =>
			call(() => {
				const answer = state.answers.find((a) => a.id === answerId);
				if (!answer) fail("notFound");
				set({
					...state,
					items: state.items.map((i) =>
						i.id === answer.itemId ? { ...i, status: "open" } : i,
					),
					answers: state.answers.filter((a) => a.id !== answerId),
				});
			}),

		resend: (answerId) =>
			call(() => {
				const at = now();
				const sent = state.answers.find((a) => a.id === answerId);
				if (!sent) fail("notFound");
				// A merge approval holds for the head it was given on, never a newer one.
				const live = state.prStatus[sent.itemId];
				if (sent.headSha && live && live.head !== sent.headSha)
					fail("headMoved");
				set({
					...state,
					answers: state.answers.map((a) =>
						a.id === answerId
							? {
									...a,
									deliveries: a.deliveries.map((d) =>
										d.state === "failed"
											? { ...d, state: "pending", at, lastError: undefined }
											: d,
									),
								}
							: a,
					),
				});
				settleLater(answerId);
			}),

		dismissFailure: (answerId) =>
			call(() => {
				set({
					...state,
					dismissedFailures: [...state.dismissedFailures, answerId],
				});
			}),

		setNotification: (key, on) =>
			call(() => {
				const notifications = { ...state.settings.notifications };
				if (on) notifications[key] = now();
				else delete notifications[key];
				patchSettings({ notifications });
			}),
		setLiveActivity: (on) => call(() => patchSettings({ liveActivity: on })),
		setQuietHours: (quietHours) => call(() => patchSettings({ quietHours })),
		setT3Factory: (on) => call(() => patchSettings({ t3Factory: on })),
		setSectionHidden: (section, hidden) =>
			call(() => {
				const rest = state.settings.hiddenSections.filter((s) => s !== section);
				patchSettings({ hiddenSections: hidden ? [...rest, section] : rest });
			}),
		removeDevice: (id) =>
			call(() => {
				set({ ...state, devices: state.devices.filter((d) => d.id !== id) });
			}),
		// The fake has one page: the whole in-memory state.
		exportPage: () =>
			call(() => ({
				table: "state",
				rows: [structuredClone(state)],
				next: null,
			})),
		deleteData: () =>
			call(() => {
				set({
					...state,
					items: [],
					answers: [],
					connections: [],
					routes: [],
					devices: [],
				});
				return { done: true };
			}),

		connect: ({ kind, provider }) =>
			call(() => {
				const connection: Connection = {
					id: `c-${kind}-${provider}-${now()}`,
					kind,
					provider,
					account: "AppElent",
					status: "active",
					lastSyncAt: now(),
					sources: [],
				};
				set({ ...state, connections: [...state.connections, connection] });
				return connection.id;
			}),
		reconnect: (id) =>
			call(() => {
				set({
					...state,
					connections: state.connections.map((c) =>
						c.id === id
							? {
									...c,
									status: "active",
									revokedAt: undefined,
									lastSyncFailed: false,
									lastSyncAt: now(),
								}
							: c,
					),
				});
			}),
		addWebhook: ({ name }) =>
			call(() => {
				const secret = `whsec_${randomToken(32)}`;
				const connection: Connection = {
					id: `c-hook-${now()}`,
					kind: "callback",
					provider: "webhook",
					account: name.trim() || "Webhook",
					status: "active",
					secretLast4: secret.slice(-4),
					sources: [],
				};
				set({ ...state, connections: [...state.connections, connection] });
				return { secret };
			}),
		dismissSetupSecret(connectionId) {
			secrets = secrets.filter((s) => s.connectionId !== connectionId);
			set(state);
		},
		getNotes: (itemId) => {
			// A stable array per item until its notes change, as
			// useSyncExternalStore needs.
			const all = state.notes ?? NO_NOTES;
			if (notesCache.source !== all) notesCache = { source: all, byItem: {} };
			notesCache.byItem[itemId] ??= all.filter((n) => n.itemId === itemId);
			return notesCache.byItem[itemId];
		},
		watchNotes: (_itemId, listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		addNote: ({ itemId, text }) =>
			call(() => {
				const item = state.items.find((i) => i.id === itemId);
				if (!item) fail("notFound");
				if (item.status !== "open") fail("itemClosed");
				const body = text.trim();
				if (!body) fail("invalidInput");
				const at = now();
				set({
					...state,
					notes: [
						...(state.notes ?? []),
						{ id: `note-${at}`, itemId, text: body, at, waiting: true },
					],
				});
			}),
		getSetup: (itemId) => state.setup.find((p) => p.itemId === itemId) ?? null,
		watchSetup: (_itemId, listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		revokeAgent: (id) =>
			call(() => {
				set({ ...state, agents: state.agents.filter((a) => a.id !== id) });
			}),

		saveTemplate: ({ section, actionId, template }) =>
			call(() => {
				set({
					...state,
					routes: state.routes.map((r) =>
						r.section === section
							? {
									...r,
									actions: r.actions.map((a) =>
										a.id === actionId ? { ...a, template } : a,
									),
								}
							: r,
					),
				});
			}),
		addRouteAction: ({ section, type }) =>
			call(() => {
				const action = {
					id: `ra-${now()}`,
					type,
					provider: providerFor(type, state.connections),
					target: type === "callback.notify" ? callbackName(state) : undefined,
					template:
						type === "issue.comment"
							? {
									nl: "[Helm] {naam}: {keuze}. {notitie}",
									en: "[Helm] {name}: {choice}. {note}",
								}
							: undefined,
				};
				const existing = state.routes.find((r) => r.section === section);
				set({
					...state,
					routes: existing
						? state.routes.map((r) =>
								r.section === section
									? { ...r, actions: [...r.actions, action] }
									: r,
							)
						: [
								...state.routes,
								{ section, actions: [action], delivered7d: 0, failed7d: 0 },
							],
				});
			}),
		removeRouteAction: ({ section, actionId }) =>
			call(() => {
				set({
					...state,
					routes: state.routes.map((r) =>
						r.section === section
							? { ...r, actions: r.actions.filter((a) => a.id !== actionId) }
							: r,
					),
				});
			}),
		testRoute: (section) =>
			call(() => {
				const last = state.answers.find((a) => a.item.section === section);
				if (!last) return 0;
				return (
					state.routes.find((r) => r.section === section)?.actions.length ?? 0
				);
			}),
	};
}

/** `answers.listBehalf`: on the user's behalf in the last 24 hours, newest first. */
function behalfRows(state: HelmState, now: number): BehalfAnswer[] {
	return [...state.answers, ...(state.reversedAnswers ?? [])]
		.filter((a) => isBehalf(a.via) && now - a.at <= REVERSE_WINDOW_MS)
		.sort((a, b) => b.at - a.at)
		.flatMap((answer) => {
			const item = state.items.find((i) => i.id === answer.itemId);
			if (!item) return [];
			// After "Later beslissen": the item's later answer, if any.
			const replacement = answer.reversed
				? (state.answers.find((a) => a.reverses === answer.id) ??
					state.answers.find(
						(a) => a.itemId === answer.itemId && a.at > answer.at,
					) ??
					null)
				: null;
			return [{ answer, item, replacement }];
		});
}

function toSnapshot(
	state: HelmState,
	setupSecrets: SetupSecret[] = [],
	now = Date.now(),
): HelmSnapshot {
	return {
		items: state.items.filter((i) => i.status === "open"),
		allItems: state.items,
		issues: state.issuesReachable ? state.issues : undefined,
		sources: state.connections.flatMap((c) => c.sources),
		unasked: state.issuesReachable ? state.unasked : [],
		issuesProvider: state.connections.find((c) => c.kind === "issues")
			?.provider,
		prStatus: state.prStatus,
		answers: state.answers,
		dismissedFailures: state.dismissedFailures,
		connections: state.connections,
		agents: state.agents,
		routes: state.routes,
		settings: state.settings,
		devices: state.devices,
		setup: Object.fromEntries(state.setup.map((p) => [p.itemId, p])),
		setupSecrets,
		behalf: behalfRows(state, now),
	};
}

/** No field set: the fake answers "too broad" (W9c). */
function isBroad(filter: SourceFilter): boolean {
	return Object.values(filter).every(
		(value) => value === undefined || (Array.isArray(value) && !value.length),
	);
}

/** A small Linear workspace for the form's pickers. */
const FAKE_CATALOG: SourceCatalog = {
	viewerId: "u-eric",
	teams: [
		{ id: "t-app", key: "APP", name: "AppElent" },
		{ id: "t-ops", key: "OPS", name: "Operations" },
	],
	projects: [
		{ id: "p-helm", name: "Helm" },
		{ id: "p-foundry", name: "Foundry" },
		{ id: "p-gather", name: "Gather" },
	],
	labels: [
		{ id: "l-bug", name: "Bug", color: "#eb5757", isGroup: false },
		{ id: "l-feature", name: "Feature", color: "#5e6ad2", isGroup: false },
		{ id: "l-unsure", name: "twijfel", color: "#f2c94c", isGroup: false },
		{ id: "g-type", name: "Type", color: "#95a2b3", isGroup: true },
		{
			id: "l-type-bug",
			name: "bug",
			color: "#eb5757",
			isGroup: false,
			parentId: "g-type",
		},
		{
			id: "l-type-chore",
			name: "chore",
			color: "#95a2b3",
			isGroup: false,
			parentId: "g-type",
		},
		{ id: "g-risk", name: "Risk", color: "#95a2b3", isGroup: true },
		{
			id: "l-risk-low",
			name: "risk:low",
			color: "#4cb782",
			isGroup: false,
			parentId: "g-risk",
		},
		{
			id: "l-risk-high",
			name: "risk:high",
			color: "#eb5757",
			isGroup: false,
			parentId: "g-risk",
		},
	],
	states: [
		{ id: "st-triage", name: "Triage", type: "triage", teamId: "t-app" },
		{ id: "st-backlog", name: "Backlog", type: "backlog", teamId: "t-app" },
		{ id: "st-todo", name: "Todo", type: "unstarted", teamId: "t-app" },
		{ id: "st-doing", name: "In Progress", type: "started", teamId: "t-app" },
		{ id: "st-done", name: "Done", type: "completed", teamId: "t-app" },
	],
	users: [
		{ id: "u-eric", name: "Eric Jansen" },
		{ id: "u-anna", name: "Anna de Vries" },
	],
};

function providerName(provider: Provider): string {
	return {
		linear: "Linear",
		github: "GitHub",
		sentry: "Sentry",
		webhook: "Webhook",
		t3: "T3 Code",
		openbot: "OpenBot",
	}[provider];
}

function providerFor(
	type: RouteActionType,
	connections: Connection[],
): Provider {
	const kind: ConnectionKind = type.startsWith("issue.")
		? "issues"
		: type.startsWith("error.")
			? "errors"
			: "callback";
	return (
		connections.find((c) => c.kind === kind)?.provider ??
		(kind === "errors" ? "sentry" : kind === "callback" ? "webhook" : "linear")
	);
}

function callbackName(state: HelmState): string {
	return (
		state.connections.find((c) => c.kind === "callback")?.account ?? "Webhook"
	);
}

function randomToken(length: number): string {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
	return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
