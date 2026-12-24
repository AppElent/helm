import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Text } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createFakeHelmData } from "../../data/fake-helm-data";
import {
	type HelmActions,
	type HelmData,
	HelmDataProvider,
	useAnswer,
	useBehalf,
} from "../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../i18n";
import { AnswerQueueProvider } from "../answer/queue/answer-queue";
import { AnswerDetailScreen } from "../answered/detail/answer-detail-screen";
import { NowInboxScreen } from "../now/inbox/now-inbox-screen";
import { ReverseSheetScreen } from "./answer/reverse-sheet-screen";
import { DefaultCallout, DefaultIgnored } from "./default/default-callout";

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => {
	const Pass = ({ children }: { children?: unknown }) => children ?? null;
	const Link = Object.assign(Pass, {
		Trigger: Pass,
		Menu: () => null,
		MenuAction: () => null,
	});
	return { Link, useRouter: () => mockRouter };
});
jest.mock("react-native-gesture-handler/ReanimatedSwipeable", () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
let mockConnected = true;
jest.mock("expo-network", () => ({
	useNetworkState: () => ({ isConnected: mockConnected }),
}));

/** The behalf fake, with `reverse` replaced by a mock and actions kept stable. */
function source(
	options: { noBehalf?: boolean; scenario?: "behalf" | "default" } = {},
) {
	const data = createFakeHelmData(options.scenario ?? "behalf");
	const reverse = jest.fn(async () => undefined);
	const wrapped = new WeakMap<HelmActions, HelmActions>();
	const helm: HelmData = {
		...data,
		...(options.noBehalf ? { useBehalf: () => [] } : {}),
		useActions() {
			const actions = data.useActions();
			const known = wrapped.get(actions);
			if (known) return known;
			const next = { ...actions, reverse };
			wrapped.set(actions, next);
			return next;
		},
	};
	return { data, helm, reverse };
}

async function show(helm: HelmData, element: ReactNode) {
	await render(tree(helm, element));
}

function tree(helm: HelmData, element: ReactNode) {
	return (
		<SafeAreaProvider
			initialMetrics={{
				frame: { x: 0, y: 0, width: 390, height: 844 },
				insets: { top: 0, left: 0, right: 0, bottom: 0 },
			}}
		>
			<LocaleProvider config={i18nConfig}>
				<HelmDataProvider source={helm}>
					<AnswerQueueProvider>{element}</AnswerQueueProvider>
				</HelmDataProvider>
			</LocaleProvider>
		</SafeAreaProvider>
	);
}

beforeEach(() => {
	jest.clearAllMocks();
	mockConnected = true;
});
afterEach(() => {
	jest.useRealTimers();
});

describe("the quiet row in Now (N1)", () => {
	it("shows answers still reversible, without changing the waiting count", async () => {
		const { helm } = source();
		await show(helm, <NowInboxScreen />);
		// Two reversible answers; the reversed one does not count.
		expect(screen.getByText("2 answered on your behalf")).toBeTruthy();
		const waiting = screen.getByText(/waiting on you/).props.children;

		await screen.unmount();
		const quiet = source({ noBehalf: true });
		await show(quiet.helm, <NowInboxScreen />);
		expect(screen.queryByTestId("behalf-row")).toBeNull();
		expect(screen.getByText(/waiting on you/).props.children).toEqual(waiting);
	});

	it("opens On your behalf in Answered", async () => {
		const { helm } = source();
		await show(helm, <NowInboxScreen />);
		await fireEvent.press(screen.getByTestId("behalf-row"));
		expect(mockRouter.push).toHaveBeenCalledWith({
			pathname: "/beantwoord",
			params: { filter: "behalf" },
		});
	});

	it("is hidden when nothing can be reversed", async () => {
		const { helm } = source({ scenario: "default" });
		await show(helm, <NowInboxScreen />);
		expect(screen.queryByTestId("behalf-row")).toBeNull();
	});
});

describe("the reverse sheet (N4)", () => {
	it("lists the agent's choice as chosen and not choosable", async () => {
		const { helm } = source();
		await show(helm, <ReverseSheetScreen answerId="an_behalf_merge" />);
		expect(screen.getByText("chosen by Claude HoE")).toBeTruthy();
		// One Choose for the other option, one for Decide later.
		expect(screen.getAllByRole("button", { name: "Choose" })).toHaveLength(2);
		expect(screen.queryByTestId("reverse-acted")).toBeNull();
	});

	it("warns when the agent already acted (N4a)", async () => {
		const { helm } = source();
		await show(helm, <ReverseSheetScreen answerId="an_behalf_export" />);
		expect(screen.getByTestId("reverse-acted")).toBeTruthy();
		expect(
			screen.getByText(/The agent already acted: export gebouwd/),
		).toBeTruthy();
	});

	it("reverses only after the 5 s undo window, with the note", async () => {
		jest.useFakeTimers();
		const { helm, reverse } = source();
		await show(helm, <ReverseSheetScreen answerId="an_behalf_export" />);
		await fireEvent.changeText(
			screen.getByLabelText("Note for the agent (optional)"),
			"Toch CSV",
		);
		const [csv] = screen.getAllByRole("button", { name: "Choose" });
		if (!csv) throw new Error("Missing choice");
		await fireEvent.press(csv);
		expect(mockRouter.back).toHaveBeenCalledTimes(1);
		expect(screen.getByText("Reversed · CSV")).toBeTruthy();
		await act(async () => {
			jest.advanceTimersByTime(4_000);
		});
		expect(reverse).not.toHaveBeenCalled();
		await act(async () => {
			jest.advanceTimersByTime(1_500);
		});
		expect(reverse).toHaveBeenCalledWith(
			expect.objectContaining({
				answerId: "an_behalf_export",
				choiceIndex: 0,
				note: "Toch CSV",
			}),
		);
	});

	it("cancels with Undo and never calls the server", async () => {
		jest.useFakeTimers();
		const { helm, reverse } = source();
		await show(helm, <ReverseSheetScreen answerId="an_behalf_merge" />);
		const buttons = screen.getAllByRole("button", { name: "Choose" });
		const later = buttons.at(-1);
		if (!later) throw new Error("Missing later");
		await fireEvent.press(later);
		expect(screen.getByText(/Back to Now/)).toBeTruthy();
		await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
		await act(async () => {
			jest.advanceTimersByTime(10_000);
		});
		expect(reverse).not.toHaveBeenCalled();
	});

	it("shows the note of an undone reversal again when the sheet reopens", async () => {
		jest.useFakeTimers();
		const { helm, reverse } = source();
		const sheet = <ReverseSheetScreen answerId="an_behalf_export" />;
		await show(helm, sheet);
		await fireEvent.changeText(
			screen.getByLabelText("Note for the agent (optional)"),
			"Toch CSV",
		);
		const [csv] = screen.getAllByRole("button", { name: "Choose" });
		if (!csv) throw new Error("Missing choice");
		await fireEvent.press(csv);
		await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
		// The sheet closed; the same queue opens it again.
		await screen.rerender(tree(helm, null));
		await screen.rerender(tree(helm, sheet));
		expect(
			screen.getByLabelText("Note for the agent (optional)").props.value,
		).toBe("Toch CSV");
		expect(reverse).not.toHaveBeenCalled();
	});

	it("sends Decide later as later, without a choice", async () => {
		jest.useFakeTimers();
		const { helm, reverse } = source();
		await show(helm, <ReverseSheetScreen answerId="an_behalf_merge" />);
		const later = screen.getAllByRole("button", { name: "Choose" }).at(-1);
		if (!later) throw new Error("Missing later");
		await fireEvent.press(later);
		await act(async () => {
			jest.advanceTimersByTime(6_000);
		});
		expect(reverse).toHaveBeenCalledWith(
			expect.objectContaining({ answerId: "an_behalf_merge", later: true }),
		);
		expect(reverse.mock.calls[0]).not.toHaveProperty("0.choiceIndex");
	});

	it("says Decide later sends no note, and names no agent getting an answer", async () => {
		jest.useFakeTimers();
		const { helm, reverse } = source();
		await show(helm, <ReverseSheetScreen answerId="an_behalf_export" />);
		expect(screen.queryByText(/Your note is not sent with it/)).toBeNull();
		await fireEvent.changeText(
			screen.getByLabelText("Note for the agent (optional)"),
			"Gaat niet mee",
		);
		expect(
			screen.getByText(
				"The item returns to Now. Your note is not sent with it.",
			),
		).toBeTruthy();
		const later = screen.getAllByRole("button", { name: "Choose" }).at(-1);
		if (!later) throw new Error("Missing later");
		await fireEvent.press(later);
		expect(screen.getByText(/gets no new answer$/)).toBeTruthy();
		await act(async () => {
			jest.advanceTimersByTime(6_000);
		});
		expect(reverse).toHaveBeenCalledWith(
			expect.objectContaining({ later: true, note: undefined }),
		);
	});

	it("finds an answer on neither list through its item", async () => {
		const { data } = source();
		const helm: HelmData = {
			...data,
			// Older than Beantwoord's 50 and Namens jou's 50, within 24 hours.
			useAnswers: () => [],
			useBehalf: () => [],
		};
		const itemId = data
			.getState()
			.answers.find((answer) => answer.id === "an_behalf_export")?.itemId;
		await show(
			helm,
			<ReverseSheetScreen answerId="an_behalf_export" itemId={itemId} />,
		);
		expect(screen.getByTestId("reverse-sheet")).toBeTruthy();
		expect(screen.getAllByRole("button", { name: "Choose" })).toHaveLength(2);

		await screen.unmount();
		await show(helm, <ReverseSheetScreen answerId="an_behalf_export" />);
		expect(screen.queryByTestId("reverse-sheet")).toBeNull();
	});

	it("cannot reverse offline (N7)", async () => {
		mockConnected = false;
		const { helm } = source();
		await show(helm, <ReverseSheetScreen answerId="an_behalf_export" />);
		for (const button of screen.getAllByRole("button", { name: "Choose" }))
			expect(button).toBeDisabled();
	});
});

describe("the answer block (N3, N5, N6)", () => {
	it("shows a delegate answer with its rule, reason and Reverse", async () => {
		const { helm } = source();
		await show(helm, <AnswerDetailScreen id="an_behalf_merge" />);
		expect(screen.getByText(/rule HoE: kleine merges en keuzes/)).toBeTruthy();
		expect(screen.getByText(/Possible until/)).toBeTruthy();
		await fireEvent.press(screen.getByRole("button", { name: "Reverse" }));
		expect(mockRouter.push).toHaveBeenCalledWith({
			pathname: "/terugdraaien/[id]",
			params: { id: "an_behalf_merge", itemId: expect.any(String) },
		});
	});

	it("disables Reverse offline (N7)", async () => {
		mockConnected = false;
		const { helm } = source();
		await show(helm, <AnswerDetailScreen id="an_behalf_merge" />);
		expect(screen.getByRole("button", { name: "Reverse" })).toBeDisabled();
		expect(screen.getByText(/You are offline/)).toBeTruthy();
	});

	it("shows a reversed answer once, not also as its own history (N5)", async () => {
		const { helm } = source();
		await show(helm, <AnswerDetailScreen id="an_behalf_sets_agent" />);
		expect(screen.getAllByText(/CI groen, risico laag/)).toHaveLength(1);
	});

	it("says until when reversing was possible after 24 hours (N6)", async () => {
		const { helm } = source({ scenario: "default" });
		await show(helm, <AnswerDetailScreen id="an_design_failed" />);
		expect(screen.getByText(/Reversing was possible until/)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
	});
});

describe("default answers on an open item (D1, D2)", () => {
	it("names the answer, the time left and the rule while one runs (D1)", async () => {
		const { data, helm } = source();
		const item = data.getState().items.find((it) => it.id === "it_behalf_week");
		if (!item) throw new Error("Missing item");
		await show(helm, <DefaultCallout item={item} />);
		expect(
			screen.getByText(
				/Helm picks “Maandag” at .* \(in \d+h\)\. Rule: Advies na 4 uur\./,
			),
		).toBeTruthy();
	});

	it("explains an ignored default and links to a new rule (D2)", async () => {
		const { data, helm } = source();
		const item = data
			.getState()
			.items.find((it) => it.id === "it_behalf_units");
		if (!item) throw new Error("Missing item");
		await show(
			helm,
			<>
				<DefaultCallout item={item} />
				<DefaultIgnored item={item} />
			</>,
		);
		expect(screen.queryByTestId("default-callout")).toBeNull();
		expect(screen.getByText(/No rule of yours allows it/)).toBeTruthy();
		await fireEvent.press(screen.getByText("Create rule"));
		expect(mockRouter.push).toHaveBeenCalledWith(
			"/instellingen/namens-jou/regel",
		);
	});
});

/** The first answer in Namens jou, as useAnswer gives it. */
function FirstBehalf() {
	const id = useBehalf()?.find((entry) => !entry.answer.reversed)?.answer.id;
	const answer = useAnswer(id ?? "");
	return (
		<Text>
			{answer ? `${answer.id} · ${answer.deliveries.length}` : String(answer)}
		</Text>
	);
}

describe("an answer Beantwoord's page no longer holds", () => {
	it("comes with its deliveries, from its item", async () => {
		const { data } = source();
		// The summary has no deliveries; the item's answer has its failed one.
		const failed = { state: "failed" } as never;
		const helm: HelmData = {
			...data,
			useAnswers: () => [],
			useItemAnswer(itemId) {
				const answer = data.useItemAnswer(itemId);
				return answer && { ...answer, deliveries: [failed] };
			},
		};
		await show(helm, <FirstBehalf />);
		expect(screen.getByText(/ · 1$/)).toBeTruthy();
	});
});

describe("the fake's Namens jou after a reopen", () => {
	it("drops a reopened replacement, then points at the new answer", async () => {
		const { data } = source();
		const picked = data
			.getBehalf()
			.find(
				(entry) =>
					!entry.answer.reversed &&
					entry.item.status === "answered" &&
					entry.item.section !== "merge" &&
					entry.item.section !== "release",
			);
		if (!picked) throw new Error("fixture has no reversible answer");
		const { answer: original, item } = picked;
		const choiceIndex = original.choiceIndex ?? 0;
		const entryOf = () =>
			data.getBehalf().find((entry) => entry.answer.id === original.id);
		const other = item.options.findIndex((_, index) => index !== choiceIndex);
		await data.actions.reverse({
			answerId: original.id,
			itemId: item.id,
			itemVersion: item.version,
			choiceIndex: other,
		});
		const replacement = entryOf()?.replacement;
		expect(replacement).toBeTruthy();
		await data.actions.reopen(replacement?.id ?? "");
		expect(entryOf()?.replacement).toBeNull();
		const reopened = data.getState().items.find((i) => i.id === item.id);
		await data.actions.answer({
			itemId: item.id,
			choiceIndex,
			itemVersion: reopened?.version ?? 0,
		});
		const now = entryOf()?.replacement;
		expect(now?.id).toBeTruthy();
		expect(now?.id).not.toBe(replacement?.id);
	});
});
