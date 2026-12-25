// The answer queue as a whole (APP-2120): the provider with its tick,
// AppState handler and Face ID retry, with the toast replaced by a probe so a
// test can press its buttons between two renders.
import type { Answer, Item } from "@helm/core/items";
import { act, render } from "@testing-library/react-native";
import { Alert, AppState, type AppStateStatus } from "react-native";
import { createFakeHelmData } from "../../../data/fake-helm-data";
import {
	type HelmActions,
	type HelmData,
	HelmDataProvider,
} from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { confirmAnswer } from "../../devices/identity/device-identity";
import { AnswerQueueProvider, useAnswerQueue } from "./answer-queue";
import { UNDO_MS } from "./answer-queue-state";
import type { AnswerToast } from "./answer-toast";

jest.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
jest.mock("expo-network", () => ({
	useNetworkState: () => ({ isConnected: true }),
}));
jest.mock("../../devices/identity/device-identity", () => ({
	confirmAnswer: jest.fn(),
	forgetConfirmation: jest.fn(),
}));
let mockToast: Parameters<typeof AnswerToast>[0] | undefined;
jest.mock("./answer-toast", () => ({
	AnswerToast: (props: Parameters<typeof AnswerToast>[0]) => {
		mockToast = props;
		// Gone with the toast: nothing is queued any more.
		require("react").useEffect(
			() => () => {
				mockToast = undefined;
			},
			[],
		);
		return null;
	},
}));

const confirm = jest.mocked(confirmAnswer);

const item = (id: string, section = "now") =>
	({
		id,
		title: `Vraag ${id}`,
		section,
		version: 1,
		refs: [],
		options: [{ label: "Ja" }, { label: "Nee" }],
	}) as unknown as Item;

const signed = () => ({
	type: "signed" as const,
	confirmation: {
		installationId: "inst_1",
		signedAt: Date.now(),
		signature: "sig",
	},
});

const refusal = (code: string) =>
	Object.assign(new Error(code), { data: { code } });

let queue: ReturnType<typeof useAnswerQueue> | undefined;
function Probe() {
	queue = useAnswerQueue();
	return null;
}

/** The behalf fake with `answer` and `reverse` replaced, actions kept stable. */
async function setup() {
	const data = createFakeHelmData("behalf");
	const answer = jest.fn<Promise<void>, Parameters<HelmActions["answer"]>>(
		async () => undefined,
	);
	const reverse = jest.fn<Promise<void>, Parameters<HelmActions["reverse"]>>(
		async () => undefined,
	);
	const wrapped = new WeakMap<HelmActions, HelmActions>();
	const helm: HelmData = {
		...data,
		useActions() {
			const actions = data.useActions();
			const known = wrapped.get(actions);
			if (known) return known;
			const next = { ...actions, answer, reverse } as HelmActions;
			wrapped.set(actions, next);
			return next;
		},
	};
	let onChange: ((state: AppStateStatus) => void) | undefined;
	jest.spyOn(AppState, "addEventListener").mockImplementation((_, fn) => {
		onChange = fn as (state: AppStateStatus) => void;
		return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
	});
	await render(
		<LocaleProvider config={i18nConfig}>
			<HelmDataProvider source={helm}>
				<AnswerQueueProvider>
					<Probe />
				</AnswerQueueProvider>
			</HelmDataProvider>
		</LocaleProvider>,
	);
	const behalfAnswer = (id: string) => {
		const found = data.getState().answers.find((a) => a.id === id);
		if (!found) throw new Error(`Missing ${id}`);
		return found as Answer;
	};
	return {
		answer,
		reverse,
		behalfAnswer,
		background: () => onChange?.("background"),
	};
}

beforeEach(() => {
	jest.useFakeTimers();
	mockToast = undefined;
	queue = undefined;
	confirm.mockReset();
	jest.spyOn(Alert, "alert").mockImplementation(() => {});
	// The jest-expo mock has no app state: in the foreground, Face ID can ask.
	Object.defineProperty(AppState, "currentState", {
		value: "active",
		configurable: true,
		writable: true,
	});
});
const realState = Object.getOwnPropertyDescriptor(AppState, "currentState");
afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
	if (realState) Object.defineProperty(AppState, "currentState", realState);
});

describe("the answer queue provider", () => {
	it("only accepts the all-ok shortcut for a round", async () => {
		const { answer } = await setup();
		const round = {
			...item("round", "test"),
			checks: [{ id: "a", scenario: "Start", expected: "Ready" }],
		};
		await act(async () => {
			expect(await queue?.submit(round, 1)).toBe(false);
			expect(await queue?.submit(round, 0)).toBe(true);
		});
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS + 250);
		});
		expect(answer).toHaveBeenCalledWith(
			expect.objectContaining({ checkResults: [{ id: "a", result: "ok" }] }),
		);
	});

	it("stays sending through a Face ID retry, also when the app goes to the background", async () => {
		const { answer, background } = await setup();
		const merge = item("item_merge", "merge");
		let finishFaceId: (value: ReturnType<typeof signed>) => void = () => {};
		confirm.mockResolvedValueOnce(signed()).mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishFaceId = resolve;
				}),
		);
		answer.mockRejectedValueOnce(refusal("recentSignInRequired"));

		await act(async () => {
			await queue?.submit(merge, 0);
		});
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS + 250);
		});
		// Refused, and Face ID asks again: the answer is still on its way.
		expect(answer).toHaveBeenCalledTimes(1);
		expect(confirm).toHaveBeenCalledTimes(2);
		expect(queue?.pendingFor(merge.id)?.phase).toBe("sending");

		// Leaving the app neither commits it again nor drops it.
		await act(async () => background());
		await act(async () => {
			jest.advanceTimersByTime(1_000);
		});
		expect(answer).toHaveBeenCalledTimes(1);
		expect(queue?.pendingFor(merge.id)?.phase).toBe("sending");

		await act(async () => finishFaceId(signed()));
		expect(answer).toHaveBeenCalledTimes(2);
		expect(queue?.pendingFor(merge.id)).toBeUndefined();
	});

	it("sends a committed answer once when the tick runs before the render of a new tap", async () => {
		const { answer } = await setup();
		const first = item("item_a");
		const second = item("item_b");
		await act(async () => {
			await queue?.submit(first, 0);
		});
		await act(async () => {
			jest.advanceTimersByTime(1_000);
		});
		await act(async () => {
			// The tap commits the first answer; the tick runs before React renders.
			void queue?.submit(second, 1);
			jest.advanceTimersByTime(250);
		});
		expect(answer).toHaveBeenCalledTimes(1);
		expect(answer.mock.calls[0]?.[0].itemId).toBe(first.id);
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS);
		});
		expect(answer.mock.calls.map(([input]) => input.itemId)).toEqual([
			first.id,
			second.id,
		]);
	});

	it("ignores an undo of an answer the tick started sending before the render", async () => {
		const { answer } = await setup();
		const one = item("item_a");
		let finish: () => void = () => {};
		answer.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					finish = resolve;
				}),
		);
		await act(async () => {
			await queue?.submit(one, 0, "Kort");
		});
		const toast = mockToast;
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS + 250);
			// Pressed on the toast as it was last rendered, still in "undo".
			toast?.onUndo();
		});
		expect(answer).toHaveBeenCalledTimes(1);
		expect(queue?.pendingFor(one.id)?.phase).toBe("sending");
		expect(queue?.draftFor(one.id)).toBeUndefined();
		await act(async () => finish());
		expect(queue?.pendingFor(one.id)).toBeUndefined();
	});

	it("answers another item normally after a reversal was undone", async () => {
		const { answer, reverse, behalfAnswer } = await setup();
		const reversed = behalfAnswer("an_behalf_export");
		await act(async () => {
			await queue?.reverse(reversed, 0, "Toch CSV", "Claude");
		});
		await act(async () => mockToast?.onUndo());
		expect(queue?.draftFor(reversed.itemId)).toBe("Toch CSV");
		const other = item("item_other");
		await act(async () => {
			await queue?.submit(other, 0);
		});
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS + 250);
		});
		expect(reverse).not.toHaveBeenCalled();
		expect(answer).toHaveBeenCalledTimes(1);
		expect(answer.mock.calls[0]?.[0].itemId).toBe(other.id);
		expect(Alert.alert).not.toHaveBeenCalled();
	});

	it("keeps a dropped reversal's note as the draft and says why", async () => {
		const { reverse, behalfAnswer, background } = await setup();
		const reversed = behalfAnswer("an_behalf_export");
		await act(async () => {
			await queue?.reverse(reversed, 0, "Toch CSV", "Claude");
		});
		// Another answer within the 5 s drops the reversal.
		await act(async () => {
			await queue?.submit(item("item_other"), 0);
		});
		expect(queue?.pendingFor(reversed.itemId)).toBeUndefined();
		expect(queue?.draftFor(reversed.itemId)).toBe("Toch CSV");
		expect(Alert.alert).toHaveBeenLastCalledWith(
			expect.stringMatching(/^Reversal of .+ not sent: you chose something/),
		);

		// Leaving the app within the 5 s drops it too.
		await act(async () => {
			await queue?.reverse(reversed, 0, "Nog eens", "Claude");
		});
		await act(async () => background());
		expect(queue?.draftFor(reversed.itemId)).toBe("Nog eens");
		expect(Alert.alert).toHaveBeenLastCalledWith(
			expect.stringMatching(/^Reversal of .+ not sent: you left the app/),
		);
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS * 2);
		});
		expect(reverse).not.toHaveBeenCalled();
	});

	it.each(["reopenLimit", "openItemsLimit"])(
		"drops a reversal refused with %s instead of offering a retry",
		async (code) => {
			const { reverse, behalfAnswer } = await setup();
			reverse.mockRejectedValueOnce(refusal(code));
			const reversed = behalfAnswer("an_behalf_export");
			await act(async () => {
				await queue?.reverse(reversed, "later", undefined, "Claude");
			});
			await act(async () => {
				jest.advanceTimersByTime(UNDO_MS + 250);
			});
			expect(reverse).toHaveBeenCalledTimes(1);
			expect(queue?.pendingFor(reversed.itemId)).toBeUndefined();
			expect(mockToast).toBeUndefined();
			expect(Alert.alert).toHaveBeenCalledTimes(1);
		},
	);

	it("keeps the note of a reversal refused for good as the draft", async () => {
		const { reverse, behalfAnswer } = await setup();
		reverse.mockRejectedValueOnce(refusal("reopenLimit"));
		const reversed = behalfAnswer("an_behalf_export");
		await act(async () => {
			await queue?.reverse(reversed, 0, "Toch CSV", "Claude");
		});
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS + 250);
		});
		expect(queue?.pendingFor(reversed.itemId)).toBeUndefined();
		expect(queue?.draftFor(reversed.itemId)).toBe("Toch CSV");
	});

	it("sends no note with Decide later", async () => {
		const { reverse, behalfAnswer } = await setup();
		const reversed = behalfAnswer("an_behalf_export");
		await act(async () => {
			await queue?.reverse(reversed, "later", "Gaat niet mee", "Claude");
		});
		await act(async () => {
			jest.advanceTimersByTime(UNDO_MS + 250);
		});
		expect(reverse).toHaveBeenCalledWith(
			expect.objectContaining({ later: true, note: undefined }),
		);
	});
});
