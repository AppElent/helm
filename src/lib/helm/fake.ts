import { needsRecentSignIn, RECENT_SIGN_IN_MINUTES } from "@helm/core/inbox";
import type {
	Answer,
	Connection,
	ConnectionKind,
	Delivery,
	Provider,
	RouteActionType,
	SectionKey,
	Settings,
	TriageField,
	TriageIssue,
} from "@helm/core/view";
import type { HelmApi, HelmSnapshot } from "./api";
import type { HelmState } from "./seed";

type Options = {
	/** Simulated round trip, so pending states show. 0 in tests. */
	latencyMs?: number;
	/** When deliveries settle after an answer. */
	deliveryMs?: number;
	now?: () => number;
};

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
	let offline = false;
	let snapshot: HelmSnapshot = toSnapshot(state);
	const listeners = new Set<() => void>();

	const set = (next: HelmState) => {
		state = next;
		snapshot = toSnapshot(state);
		for (const listener of listeners) listener();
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

	const patchIssue = (id: string, patch: Partial<TriageIssue>) =>
		set({
			...state,
			issues: state.issues.map((i) => (i.id === id ? { ...i, ...patch } : i)),
		});

	const patchSettings = (patch: Partial<Settings>) =>
		set({ ...state, settings: { ...state.settings, ...patch } });

	return {
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		getSnapshot: () => snapshot,
		setOffline(value) {
			offline = value;
		},

		answer: ({ itemId, optionId, note, recentSignInAt }) =>
			call(() => {
				const item = state.items.find((i) => i.id === itemId);
				if (!item) fail("notFound");
				if (item.status !== "open") fail("itemClosed");
				const option = item.options.find((o) => o.id === optionId);
				if (!option) fail("notFound");
				const at = now();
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
		setSectionHidden: (section, hidden) =>
			call(() => {
				const rest = state.settings.hiddenSections.filter((s) => s !== section);
				patchSettings({ hiddenSections: hidden ? [...rest, section] : rest });
			}),
		removeDevice: (id) =>
			call(() => {
				set({ ...state, devices: state.devices.filter((d) => d.id !== id) });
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

function toSnapshot(state: HelmState): HelmSnapshot {
	return {
		items: state.items.filter((i) => i.status === "open"),
		allItems: state.items,
		issues: state.issuesReachable ? state.issues : undefined,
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
	};
}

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
