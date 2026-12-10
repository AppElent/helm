import { useAuth } from "@clerk/expo";
import { providerName } from "@helm/core/connections";
import { type DeviceRegistration, spkiFromX962 } from "@helm/core/devices";
import { useAction, useMutation } from "convex/react";
import * as SecureStore from "expo-secure-store";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Id } from "../convex/api";
import { useQuery } from "../convex/query-cache";
import { getInstallationId } from "../features/devices/identity/device-identity";
import {
	type ServerItem,
	settingsUpdates,
	toAnswers,
	toConnections,
	toDevices,
	toItem,
	toRoutes,
	toSettings,
	toSources,
	unreachableProvider,
} from "./convex-mapping";
import type { HelmActions, HelmData, ThreadStarts } from "./helm-data";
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

function useOpenItems(): ServerItem[] | undefined {
	return useQuery(api.items.listOpen, NO_ARGS);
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
	const settings = useQuery(api.settings.get, NO_ARGS);
	const answered = useQuery(api.items.listAnswered, NO_ARGS);
	const devices = useQuery(api.devices.list, NO_ARGS);
	const answer = useMutation(api.items.answer);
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
	const setThreadStart = useMutation(api.connections.setThreadStart);
	const requestThread = useAction(api.threadStarts.request);
	const editIssue = useAction(api.sources.editIssue);
	const approveSetup = useAction(api.setupProposals.approve);
	const rejectSetup = useMutation(api.setupProposals.reject);
	const open = useOpenItems();
	// Read at call time, so `actions` stays the same object while these
	// queries change: the device registration effect re-runs on `actions`, and
	// each registration changes `devices.list`.
	const latest = useRef({ answered, devices, settings, open });
	latest.current = { answered, devices, settings, open };

	return useMemo<HelmActions>(() => {
		const answerRow = (answerId: string) => {
			const row = latest.current.answered?.find(
				(r) => r.answer?.id === answerId,
			);
			if (!row) throw new Error(`No answer ${answerId}.`);
			return row;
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
			async answer(input) {
				const kind = latest.current.open?.find(
					(item) => item.id === input.itemId,
				)?.kind;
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
			async reopen(answerId) {
				await reopen({ itemId: answerRow(answerId).item.id });
			},
			async resend(answerId) {
				for (const delivery of answerRow(answerId).deliveries)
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
			async setThreadStart(connectionId, on, expect) {
				const { replaced } = await setThreadStart({
					connectionId: connectionId as Id<"connections">,
					on,
					expect: expect as Id<"connections"> | null | undefined,
				});
				return {
					replaced: replaced && {
						id: replaced.id,
						provider: providerName(replaced.provider),
						account: replaced.account ?? replaced.name,
					},
				};
			},
			async prepareThread(itemId) {
				return await requestThread({ itemId: itemId as Id<"items"> });
			},
		};
	}, [
		getToken,
		userId,
		answer,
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
		setThreadStart,
		requestThread,
		editIssue,
		approveSetup,
		rejectSetup,
	]);
}

export const convexHelmData: HelmData = {
	useItems() {
		const open = useOpenItems();
		return useMemo(() => open?.map(toItem), [open]);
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
	useThreadStarts() {
		const list = useQuery(api.threadStarts.list, NO_ARGS);
		return useMemo<ThreadStarts | undefined>(
			() =>
				list && {
					connected: list.connected,
					starts: Object.fromEntries(
						list.starts.map((start) => [start.itemId, start]),
					),
				},
			[list],
		);
	},
	// By item id, not from the recent list: an older open proposal still has its card.
	useSetupProposal(item) {
		const proposal = useQuery(
			api.setupProposals.forItem,
			item.kind === "setup" ? { itemId: item.id as Id<"items"> } : "skip",
		);
		return item.kind === "setup" ? proposal : null;
	},
	useUnreachableProvider() {
		const connections = useQuery(api.connections.list, NO_ARGS);
		return connections ? unreachableProvider(connections) : null;
	},
	useActions,
};
