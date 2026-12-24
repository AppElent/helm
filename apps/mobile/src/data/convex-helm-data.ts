import { useAuth } from "@clerk/expo";
import { type DeviceRegistration, spkiFromX962 } from "@helm/core/devices";
import { deviceRuleMessage } from "@helm/core/model";
import {
	reviewDecisions,
	ruleReviewDeviceArgs,
	STATS_TICK_MS,
} from "@helm/core/rule-review";
import { needsConfirmationSection } from "@helm/core/sections";
import { useAction, useConvex, useMutation } from "convex/react";
import * as SecureStore from "expo-secure-store";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Id } from "../convex/api";
import { useQuery } from "../convex/query-cache";
import {
	getInstallationId,
	signConfirmation,
} from "../features/devices/identity/device-identity";
import { useNow } from "../ui/use-now";
import {
	type ServerItem,
	settingsUpdates,
	toAnswer,
	toAnswers,
	toBehalf,
	toConnections,
	toDevices,
	toItem,
	toItemAnswer,
	toRoutes,
	toSettings,
	toSources,
	unreachableProvider,
} from "./convex-mapping";
import type { HelmActions, HelmData } from "./helm-data";
import { addSetupSecrets } from "./setup-secrets";

const TRIAGE_EDIT_FIELDS = ["app", "priority", "risk", "type"] as const;

/**
 * The phone's data over Convex (the APP-1048 functions), behind the same
 * `HelmData` the fake implements for tests. Triaged's field edits go to the
 * issue (APP-1198). Not on the server yet, and refused with
 * `actionUnavailable` like on the web: test deliveries of a route (APP-1051).
 */

const MCP_URL = "https://helm.appelent.nl/mcp";

/** The device key the server has for this install, so it is sent only when it changed. */
const REGISTERED_KEY = "helm.deviceKey.registered";

const NO_ARGS = {};

function unavailable(): never {
	throw Object.assign(new Error("actionUnavailable"), {
		data: { code: "actionUnavailable" },
	});
}

// Bind each Face ID prompt to the exact change. Cancellation sends nothing.
async function ruleProof(input: unknown, sensitive: boolean, reason: string) {
	if (!sensitive) return;
	const at = Date.now();
	const result = await signConfirmation(
		deviceRuleMessage(input, at),
		at,
		reason,
	);
	if (result.type === "cancelled") return null;
	if (result.type === "unavailable")
		throw Object.assign(new Error("deviceUnknown"), {
			data: { code: "deviceUnknown" },
		});
	return result.confirmation;
}

function useOpenItems(): ServerItem[] | undefined {
	return useQuery(api.items.listOpen, { limit: 500 });
}

function useInstallationId(): string | null {
	const [id, setId] = useState<string | null>(null);
	useEffect(() => {
		let cancelled = false;
		getInstallationId()
			.then((value) => {
				if (!cancelled) setId(value);
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, []);
	return id;
}

function useActions(): HelmActions {
	const { getToken, userId } = useAuth();
	const convex = useConvex();
	const settings = useQuery(api.settings.get, NO_ARGS);
	const devices = useQuery(api.devices.list, NO_ARGS);
	const saveRule = useAction(api.delegation.save);
	const enableRule = useAction(api.delegation.setEnabled);
	const removeRule = useMutation(api.delegation.remove);
	const decideReview = useAction(api.ruleReviews.decide);
	const answer = useMutation(api.items.answer);
	const reverse = useMutation(api.answers.reverse);
	const reopen = useMutation(api.items.reopen);
	const retry = useMutation(api.deliveries.retry);
	const updateSettings = useMutation(api.settings.update);
	const register = useMutation(api.devices.register);
	const setDeviceKey = useAction(api.devices.setDeviceKey);
	const removeDevice = useMutation(api.devices.remove);
	const setLocale = useMutation(api.profiles.setLocale);
	const saveSource = useMutation(api.sources.save);
	const removeSource = useMutation(api.sources.remove);
	const syncNow = useMutation(api.sources.syncNow);
	const testSource = useAction(api.sources.test);
	const sourceOptions = useAction(api.sources.options);
	const removeConnection = useMutation(api.connections.remove);
	const editIssue = useAction(api.sources.editIssue);
	const approveSetup = useAction(api.setupProposals.approve);
	const getPreview = useAction(api.refPreviews.get);
	const rejectSetup = useMutation(api.setupProposals.reject);
	const addNote = useMutation(api.notes.add);
	const open = useOpenItems();
	// Read at call time, so `actions` stays the same object while these
	// queries change: the device registration effect re-runs on `actions`, and
	// each registration changes `devices.list`.
	const latest = useRef({ devices, settings, open });
	latest.current = { devices, settings, open };

	return useMemo<HelmActions>(() => {
		// Beantwoord's page, else the item of an answer in Namens jou: the
		// answer detail shows those too (useAnswer), also when they are older.
		const answerRow = async (answerId: string) => {
			const rows = await convex.query(api.items.listAnswered, NO_ARGS);
			const row = rows.find((r) => r.answer?.id === answerId);
			if (row) return row;
			const behalf = await convex.query(api.answers.listBehalf, NO_ARGS);
			const entry = behalf.find(
				(e) => e.answer.id === answerId || e.replacement?.id === answerId,
			);
			if (entry) {
				const detail = await convex.query(api.items.get, {
					itemId: entry.item.id,
				});
				if (detail.answer?.id === answerId) return detail;
			}
			throw new Error(`No answer ${answerId}.`);
		};

		/**
		 * Stores the Secure Enclave key when the server has none for this
		 * phone, or the phone has a new key. The server takes it only
		 * within five minutes of a sign-in (a fresh Clerk session token), so a
		 * stolen session cannot plant its own; later attempts wait for the next
		 * sign-in.
		 */
		const storeKey = async (
			registration: DeviceRegistration,
			hasDeviceKey: boolean,
		) => {
			const { publicKey, installationId } = registration;
			if (!publicKey) return;
			const registered = `${userId}:${publicKey}`;
			if (hasDeviceKey && SecureStore.getItem(REGISTERED_KEY) === registered)
				return;
			const sessionToken = await getToken({ skipCache: true });
			if (!sessionToken) return;
			await setDeviceKey({
				installationId,
				publicKey: spkiFromX962(publicKey),
				sessionToken,
			});
			SecureStore.setItem(REGISTERED_KEY, registered);
		};

		return {
			async saveRule(input, reason) {
				const proof = await ruleProof(
					input,
					input.match.sections.some(needsConfirmationSection) ||
						input.allowHighMerge,
					reason,
				);
				if (proof === null) return false;
				await saveRule({ ...input, proof });
				return true;
			},
			async enableRule(rule, enabled, reason) {
				const input = { id: rule._id, updatedAt: rule.updatedAt, enabled };
				const proof = await ruleProof(
					input,
					enabled &&
						(rule.match.sections.some(needsConfirmationSection) ||
							rule.allowHighMerge),
					reason,
				);
				if (proof !== null) await enableRule({ ...input, proof });
			},
			async removeRule(id) {
				await removeRule({ id });
			},
			async addNote({ itemId, text }) {
				await addNote({ itemId, text });
			},
			async decideRuleReview({ reason, ...input }) {
				const args = { ...input, itemId: input.itemId as Id<"items"> };
				const proof = await ruleProof(ruleReviewDeviceArgs(args), true, reason);
				if (!proof) return false;
				await decideReview({ ...args, proof });
				return true;
			},
			async answer(input) {
				const kind = latest.current.open?.find(
					(item) => item.id === input.itemId,
				)?.kind;
				if (kind === "ruleReview") {
					// The server writes the options in decision order: the
					// proposal first, unless the proposal is to turn it off.
					const options = latest.current.open?.find(
						(item) => item.id === input.itemId,
					)?.options;
					const decision = reviewDecisions({
						op: options?.length === 2 ? "disable" : "widen",
					})[input.choiceIndex];
					if (!decision)
						throw Object.assign(new Error("invalidOption"), {
							data: { code: "invalidOption" },
						});
					await decideReview({
						itemId: input.itemId as Id<"items">,
						itemVersion: input.itemVersion,
						decision,
						comment: input.note,
					});
					return;
				}
				if (kind === "setup") {
					const itemId = input.itemId as Id<"items">;
					if (input.choiceIndex !== 0) {
						await rejectSetup({ itemId, comment: input.note });
						return;
					}
					// The account that approved: a response after sign-out or an
					// account switch is dropped by the secret queue.
					const owner = userId;
					const result = await approveSetup({ itemId, comment: input.note });
					if (!result.applied) {
						const code =
							result.reason === "itemClosed" ? "itemClosed" : "setupStale";
						throw Object.assign(new Error(code), { data: { code } });
					}
					addSetupSecrets(owner, result.secrets);
					return;
				}
				await answer({
					itemId: input.itemId as Id<"items">,
					choiceIndex: input.choiceIndex,
					itemVersion: input.itemVersion,
					comment: input.note,
					headSha: input.headSha,
					device: input.confirmation,
				});
			},
			async reverse(input) {
				await reverse({
					answerId: input.answerId,
					itemVersion: input.itemVersion,
					...(input.later
						? { later: true }
						: { choiceIndex: input.choiceIndex, headSha: input.headSha }),
					note: input.note,
					device: input.confirmation,
				});
			},
			async reopen(answerId) {
				const row = await answerRow(answerId);
				await reopen({ itemId: row.item.id });
			},
			async resend(answerId) {
				const row = await answerRow(answerId);
				for (const delivery of row.deliveries)
					if (delivery.state === "failed")
						await retry({ deliveryId: delivery.id });
			},
			// One field per edit; the row changes once Linear took it.
			async updateTriage(itemId, fields) {
				for (const field of TRIAGE_EDIT_FIELDS) {
					const value = fields[field];
					if (value)
						await editIssue({ itemId: itemId as Id<"items">, field, value });
				}
			},
			async saveSettings(patch) {
				const { settings } = latest.current;
				if (!settings) throw new Error("Settings are not loaded yet.");
				for (const update of settingsUpdates(toSettings(settings), patch))
					await updateSettings(update);
			},
			async registerDevice(registration) {
				const device = await register({
					installationId: registration.installationId,
					name: registration.name,
					pushToken: registration.pushToken ?? undefined,
					liveActivityToken: registration.liveActivityStartToken ?? undefined,
				});
				await storeKey(registration, device.hasDeviceKey);
			},
			// The server starts and updates the Live Activity with the
			// push-to-start token from `registerDevice`; it keeps no
			// per-activity tokens yet.
			setLiveActivityToken: async () => {},
			async removeDevice(installationId) {
				const device = latest.current.devices?.find(
					(d) => d.installationId === installationId,
				);
				if (!device) throw new Error(`No device ${installationId}.`);
				await removeDevice({ deviceId: device.id });
			},
			async saveLocale(locale) {
				await setLocale({ locale });
			},
			tryRoute: async () => unavailable(),
			async saveSource({ sourceId, connectionId, ...draft }) {
				return await saveSource({
					sourceId: sourceId as Id<"sources"> | undefined,
					connectionId: connectionId as Id<"connections">,
					...draft,
				});
			},
			async removeSource(sourceId) {
				await removeSource({ sourceId: sourceId as Id<"sources"> });
			},
			async testSource({ connectionId, ...rule }) {
				return await testSource({
					connectionId: connectionId as Id<"connections">,
					...rule,
				});
			},
			async sourceOptions(connectionId) {
				return await sourceOptions({
					connectionId: connectionId as Id<"connections">,
				});
			},
			async syncNow() {
				await syncNow({});
			},
			async removeConnection(connectionId) {
				await removeConnection({
					connectionId: connectionId as Id<"connections">,
				});
			},
			async refPreview(ref) {
				return await getPreview({ kind: ref.kind, url: ref.url });
			},
		};
	}, [
		convex,
		saveRule,
		enableRule,
		removeRule,
		getToken,
		userId,
		answer,
		reverse,
		reopen,
		retry,
		updateSettings,
		register,
		setDeviceKey,
		removeDevice,
		setLocale,
		saveSource,
		removeSource,
		syncNow,
		testSource,
		sourceOptions,
		removeConnection,
		editIssue,
		approveSetup,
		rejectSetup,
		addNote,
		getPreview,
		decideReview,
	]);
}

export const convexHelmData: HelmData = {
	useItems() {
		const open = useOpenItems();
		return useMemo(() => open?.map(toItem), [open]);
	},
	useClosedItems() {
		// The same subscription as useAnswers: closed items come with their answer, if any.
		const rows = useQuery(api.items.listAnswered, NO_ARGS);
		return useMemo(
			// The server lists closed items only.
			() => rows?.map((row) => toItem(row.item)),
			[rows],
		);
	},
	useAnswers() {
		const rows = useQuery(api.items.listAnswered, NO_ARGS);
		const connections = useQuery(api.connections.list, NO_ARGS);
		return useMemo(
			() =>
				rows && connections
					? toAnswers(rows, connections.connections)
					: undefined,
			[rows, connections],
		);
	},
	useItemAnswer(itemId) {
		const detail = useQuery(api.items.get, itemId ? { itemId } : "skip");
		const connections = useQuery(api.connections.list, NO_ARGS);
		return useMemo(
			() =>
				detail && connections
					? toItemAnswer(detail, connections.connections)
					: undefined,
			[detail, connections],
		);
	},
	useBehalf() {
		const rows = useQuery(api.answers.listBehalf, NO_ARGS);
		return useMemo(() => rows && toBehalf(rows), [rows]);
	},
	useReversed(itemId) {
		const detail = useQuery(api.items.get, itemId ? { itemId } : "skip");
		return useMemo(
			() =>
				detail &&
				(detail.reversed ?? []).map((answer) =>
					toAnswer(answer, detail.item, [], () => ""),
				),
			[detail],
		);
	},
	useSettings() {
		const settings = useQuery(api.settings.get, NO_ARGS);
		return useMemo(() => settings && toSettings(settings), [settings]);
	},
	useDevices() {
		const devices = useQuery(api.devices.list, NO_ARGS);
		const installationId = useInstallationId();
		return useMemo(
			() => devices && toDevices(devices, installationId),
			[devices, installationId],
		);
	},
	useConnections() {
		const connections = useQuery(api.connections.list, NO_ARGS);
		const open = useOpenItems();
		return useMemo(
			() => connections && open && toConnections(connections, open, MCP_URL),
			[connections, open],
		);
	},
	useRules() {
		return useQuery(api.delegation.list, NO_ARGS);
	},
	useRuleAnswers(ruleId) {
		return useQuery(api.delegation.recentAnswers, {
			id: ruleId as Id<"delegationRules">,
		});
	},
	useRuleStats(ruleId) {
		const tick = Math.floor(useNow() / STATS_TICK_MS);
		return useQuery(api.delegation.stats, {
			id: ruleId as Id<"delegationRules">,
			tick,
		});
	},
	useRuleReview(item) {
		const review = useQuery(
			api.ruleReviews.forItem,
			item.kind === "ruleReview" ? { itemId: item.id as Id<"items"> } : "skip",
		);
		return item.kind === "ruleReview" ? review : null;
	},
	useRuleOptions() {
		return useQuery(api.delegation.options, NO_ARGS);
	},
	useRoutes() {
		const routes = useQuery(api.routes.list, NO_ARGS);
		const connections = useQuery(api.connections.list, NO_ARGS);
		return useMemo(
			() => routes && connections && toRoutes(routes, connections.connections),
			[routes, connections],
		);
	},
	useSources() {
		const rows = useQuery(api.sources.list, NO_ARGS);
		return useMemo(() => rows && toSources(rows), [rows]);
	},
	// By item id, not from the recent list: an older open proposal still has its card.
	useSetupProposal(item) {
		const proposal = useQuery(
			api.setupProposals.forItem,
			item.kind === "setup" ? { itemId: item.id as Id<"items"> } : "skip",
		);
		return item.kind === "setup" ? proposal : null;
	},
	useItemNotes(itemId) {
		return useQuery(api.notes.forItem, { itemId });
	},
	useUnreachableProvider() {
		const connections = useQuery(api.connections.list, NO_ARGS);
		return connections ? unreachableProvider(connections) : null;
	},
	useActions,
};
