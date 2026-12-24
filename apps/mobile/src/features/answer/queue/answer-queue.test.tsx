import type { Item } from "@helm/core/items";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createFakeHelmData } from "../../../data/fake-helm-data";
import {
	type HelmActions,
	type HelmData,
	HelmDataProvider,
} from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { AnswerQueueProvider, useAnswerQueue } from "./answer-queue";
import { UNDO_MS } from "./answer-queue-state";

jest.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
jest.mock("expo-network", () => ({
	useNetworkState: () => ({ isConnected: true }),
}));

const item = {
	id: "item_q",
	title: "Vraag",
	section: "now",
	version: 1,
	refs: [],
	options: [{ label: "Ja" }, { label: "Nee" }],
} as unknown as Item;

let queue: ReturnType<typeof useAnswerQueue> | undefined;
function Probe() {
	queue = useAnswerQueue();
	return null;
}

describe("answer queue notes (APP-1833)", () => {
	afterEach(() => jest.useRealTimers());

	it("keeps a note sent on its own out of the retry, also after the app went to the background", async () => {
		jest.useFakeTimers();
		const data = createFakeHelmData("default");
		const answer = jest
			.fn<Promise<void>, Parameters<HelmActions["answer"]>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue(undefined);
		const wrapped = new WeakMap<HelmActions, HelmActions>();
		const helm: HelmData = {
			...data,
			useActions() {
				const actions = data.useActions();
				const known = wrapped.get(actions);
				if (known) return known;
				const next = { ...actions, answer } as HelmActions;
				wrapped.set(actions, next);
				return next;
			},
		};
		let onChange: ((state: AppStateStatus) => void) | undefined;
		jest.spyOn(AppState, "addEventListener").mockImplementation((_, fn) => {
			onChange = fn as (state: AppStateStatus) => void;
			return { remove: () => {} } as ReturnType<
				typeof AppState.addEventListener
			>;
		});

		await render(
			<SafeAreaProvider
				initialMetrics={{
					frame: { x: 0, y: 0, width: 390, height: 844 },
					insets: { top: 0, left: 0, right: 0, bottom: 0 },
				}}
			>
				<LocaleProvider config={i18nConfig}>
					<HelmDataProvider source={helm}>
						<AnswerQueueProvider>
							<Probe />
						</AnswerQueueProvider>
					</HelmDataProvider>
				</LocaleProvider>
			</SafeAreaProvider>,
		);

		await act(async () => {
			await queue?.submit(item, 0, "Waarom zo?");
		});
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS + 500);
		});
		expect(answer).toHaveBeenCalledTimes(1);
		expect(queue?.draftFor(item.id)).toBe("Waarom zo?");

		// The same text went out as a note without an answer, then the app left.
		await act(async () => queue?.clearDraft(item.id, "Waarom zo?"));
		await act(async () => onChange?.("background"));

		await fireEvent.press(screen.getByText("Try again"));
		expect(answer).toHaveBeenCalledTimes(2);
		expect(answer.mock.calls[1]?.[0].note).toBeUndefined();
	});
});
