import type { Answer } from "@helm/core/items";
import type { SetupProposal } from "@helm/core/setup";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { fakeSetup } from "../../../data/fake-fixtures";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { AnswerDetailScreen } from "./answer-detail-screen";

const AT = new Date(2026, 11, 4, 15, 14).getTime();
const base: Answer = {
	id: "an_setup",
	itemId: "it_setup_t3",
	item: {
		title: "Helm instellen voor de T3-fabriek",
		displayId: "setup1",
		section: "choice",
		kind: "setup",
		app: "Helm",
	},
	choice: "Goedkeuren",
	at: AT,
	deliveries: [],
};

let mockAnswer: Answer = base;
let mockProposal: SetupProposal | null | undefined;
const mockPush = jest.fn();
jest.mock("../../../data/helm-data", () => ({
	useAnswer: () => mockAnswer,
	useHelmActions: () => ({}),
	useSetupProposal: () => mockProposal,
}));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));

const show = () =>
	render(
		<LocaleProvider config={i18nConfig}>
			<AnswerDetailScreen id="an_setup" />
		</LocaleProvider>,
	);

beforeEach(() => {
	mockAnswer = base;
	mockProposal = undefined;
	mockPush.mockClear();
});

it("shows an applied proposal with links to Connections and Routes", async () => {
	mockProposal = {
		...fakeSetup(),
		state: "applied",
		applied: {
			connections: [{ id: "c1", name: "T3 factory", secretHint: "9f2c" }],
			routes: [
				{ id: "r1", name: "Testen naar T3" },
				{ id: "r_choice", name: "Keuzes" },
			],
			at: AT,
		},
	};
	await show();
	expect(
		screen.getByText(/^Applied on .*1 connection and 2 routes\./),
	).toBeTruthy();
	expect(screen.getByText("T3 factory")).toBeTruthy();
	expect(screen.queryByText("YOUR ANSWER")).toBeNull();

	await fireEvent.press(screen.getByRole("link", { name: "Connections" }));
	expect(mockPush).toHaveBeenLastCalledWith("/instellingen/verbindingen");
	await fireEvent.press(screen.getByRole("link", { name: "Routes" }));
	expect(mockPush).toHaveBeenLastCalledWith("/instellingen/routes");
});

it("shows a rejected proposal without links, and keeps the note", async () => {
	mockAnswer = { ...base, choice: "Afwijzen", note: "Nog niet" };
	mockProposal = { ...fakeSetup(), state: "rejected" };
	await show();
	expect(screen.getByText(/^Rejected on .*Nothing changed\./)).toBeTruthy();
	expect(screen.queryByRole("link")).toBeNull();
	expect(screen.getByText("Nog niet")).toBeTruthy();
});

it("falls back to the plain answer without a settled proposal", async () => {
	await show();
	expect(screen.getByText("Goedkeuren")).toBeTruthy();
	expect(screen.queryByText(/^Applied/)).toBeNull();
});
