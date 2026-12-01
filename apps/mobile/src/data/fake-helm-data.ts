import type { Answer, Item } from "@helm/core/items";
import { useSyncExternalStore } from "react";
import { type FakeScenario, type FakeState, fakeState } from "./fake-fixtures";
import type { HelmActions, HelmData } from "./helm-data";

/**
 * The typed fake behind `HelmData`, for development and simulator proofs
 * while APP-1048 builds the Convex functions. It keeps everything in memory:
 * an answer closes its item and its deliveries settle a moment later.
 */
const SETTLE_MS = 1_500;

export type FakeHelmData = HelmData & {
	getState(): FakeState;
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

	const actions: HelmActions = {
		async answer(input) {
			const item = state.items.find(
				(candidate) => candidate.id === input.itemId,
			);
			if (item?.status !== "open") throw new Error("Item is no longer open.");
			const at = clock();
			answerSeq += 1;
			const answer: Answer = {
				id: `an_fake_${answerSeq}`,
				itemId: item.id,
				item: {
					title: item.title,
					displayId: item.displayId,
					section: item.section,
					app: item.app,
				},
				choice: item.options[input.choiceIndex]?.label ?? "",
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
			updateItem(answer.itemId, (item) => ({
				...item,
				status: "open",
				createdAt: clock(),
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
	};

	return {
		getState: () => state,
		actions,
		setScenario: (next) => set(() => fakeState(clock(), next)),
		useItems: () => use((s) => s.items),
		useAnswers: () => use((s) => s.answers),
		useSettings: () => use((s) => s.settings),
		useDevices: () => use((s) => s.devices),
		useConnections: () => use((s) => s.connections),
		useRoutes: () => use((s) => s.routes),
		useUnreachableProvider: () => use((s) => s.unreachableProvider),
		useActions: () => actions,
	};
}
