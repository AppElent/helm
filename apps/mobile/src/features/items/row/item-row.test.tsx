import type { Item } from "@helm/core/items";
import type { SetupProposal } from "@helm/core/setup";
import {
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { fakeSetup } from "../../../data/fake-fixtures";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { ItemRow } from "./item-row";
import { StackRow } from "./stack-row";

const mockSubmit = jest.fn(() => Promise.resolve(true));
jest.mock("../../answer/queue/answer-queue", () => ({
	useAnswerQueue: () => ({ submit: mockSubmit, pendingFor: () => undefined }),
}));
let mockProposal: SetupProposal | null = null;
const mockUseSetupProposal = jest.fn((_item: unknown) => mockProposal);
jest.mock("../../../data/helm-data", () => ({
	useSetupProposal: (item: unknown) => mockUseSetupProposal(item),
}));
jest.mock("expo-symbols", () => {
	const { View } = jest.requireActual("react-native");
	return {
		SymbolView: ({ name }: { name: string }) => (
			<View testID={`symbol-${name}`} />
		),
	};
});
jest.mock("expo-router", () => {
	const Pass = ({ children }: { children?: ReactNode }) => children ?? null;
	const Link = Object.assign(Pass, {
		Trigger: Pass,
		Menu: () => null,
		MenuAction: () => null,
	});
	return { Link, useRouter: () => ({ push: jest.fn() }) };
});
jest.mock("react-native-gesture-handler/ReanimatedSwipeable", () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => children,
}));

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 2, 12, 0);

function item(overrides: Partial<Item> = {}): Item {
	return {
		id: "i1",
		displayId: "APP-1096",
		section: "merge",
		kind: "merge",
		title:
			"APP-1096: Welke regel geldt voor nieuwe en getrieerde issues uit Linear?",
		question: "Een gebruiker vraagt of de pull-adapter de issues mag ophalen",
		options: [{ label: "Voorstel zo bouwen" }, { label: "Later" }],
		recommended: 0,
		refs: [
			{
				kind: "issue",
				provider: "Linear",
				externalId: "APP-1096",
				url: "https://linear.app/appelent/issue/APP-1096",
			},
		],
		blocksWork: true,
		app: "Helm",
		status: "open",
		createdAt: NOW - 4 * HOUR,
		version: 1,
		origin: { type: "mcp", client: "Claude" },
		...overrides,
	};
}

function wrap(children: ReactNode) {
	return render(
		<LocaleProvider config={i18nConfig}>{children}</LocaleProvider>,
	);
}

it("puts two one-tap buttons on their own line below the full-width text", async () => {
	await wrap(<ItemRow item={item()} now={NOW} />);

	// The title drops its own ID prefix; the ID stays in the meta line.
	expect(
		screen.getByText(
			"Welke regel geldt voor nieuwe en getrieerde issues uit Linear?",
		),
	).toBeTruthy();
	expect(screen.getByText("APP-1096")).toBeTruthy();
	expect(screen.getByText("blocks work")).toBeTruthy();

	const actions = screen.getByTestId("row-actions");
	const row = screen.getByTestId("item-row");
	// The buttons sit below the text (a column row), right-aligned.
	expect(StyleSheet.flatten(row.props.style).flexDirection).not.toBe("row");
	expect(StyleSheet.flatten(actions.props.style).justifyContent).toBe(
		"flex-end",
	);
	// The buttons are part of the row, outside the text column's press area.
	expect(within(row).getByTestId("row-actions")).toBe(actions);
	expect(within(actions).queryByTestId("row-meta")).toBeNull();

	await fireEvent.press(screen.getByText("Voorstel zo bouwen"));
	expect(mockSubmit).toHaveBeenCalledWith(item(), 0);
	await fireEvent.press(screen.getByText("Later"));
	expect(mockSubmit).toHaveBeenCalledWith(item(), 1);
});

it("keeps the meta line on one line", async () => {
	await wrap(<ItemRow item={item()} now={NOW} />);
	const meta = screen.getByTestId("row-meta");
	expect(StyleSheet.flatten(meta.props.style).flexWrap).toBeUndefined();
});

it("writes a stack header without empty advice and with one equal wait", async () => {
	const items = [
		item({ id: "a", recommended: undefined }),
		item({ id: "b", recommended: undefined }),
	];
	await wrap(<StackRow section="merge" app="Helm" items={items} now={NOW} />);
	expect(screen.getByText("Merge · 4h")).toBeTruthy();
	expect(screen.queryByText(/—/)).toBeNull();
	expect(screen.queryByText(/4–4h/)).toBeNull();
});

it("writes a stack header with advice and a wait range", async () => {
	const items = [
		item({ id: "a" }),
		item({ id: "b", createdAt: NOW - 9 * HOUR }),
	];
	await wrap(<StackRow section="merge" app="Helm" items={items} now={NOW} />);
	expect(
		screen.getByText("Merge, recommended: Voorstel zo bouwen · 4–9h"),
	).toBeTruthy();
});

it("lets a long one-tap label in a stacked row wrap onto two lines", async () => {
	const long = "Klusjes in Taken vindbaar maken";
	await wrap(
		<ItemRow
			item={item({ options: [{ label: long }, { label: "Later" }] })}
			now={NOW}
			stacked
		/>,
	);
	const label = screen.getByText(long);
	expect(label.props.numberOfLines).toBe(2);
	// The button may narrow to the row's width, so the label wraps.
	const button = screen.getByRole("button", { name: long });
	expect(StyleSheet.flatten(button.props.style).flexShrink).toBe(1);
	// The stack-child indent stays.
	const row = screen.getByTestId("item-row");
	expect(StyleSheet.flatten(row.props.style).paddingLeft).toBe(32);
});

describe("a setup row (APP-1338)", () => {
	const setupItem = item({
		kind: "setup",
		section: "choice",
		blocksWork: false,
		title: "Helm instellen voor de T3-fabriek",
		options: [{ label: "Goedkeuren" }, { label: "Afwijzen" }],
	});
	afterEach(() => {
		mockProposal = null;
	});

	it("shows its kind, its change count and its own symbol, and no one-tap answer", async () => {
		mockProposal = fakeSetup();
		await wrap(<ItemRow item={setupItem} now={NOW} />);
		expect(screen.getByText("setup")).toBeTruthy();
		expect(mockUseSetupProposal).toHaveBeenCalledWith(setupItem);
		expect(screen.getByText("3 changes")).toBeTruthy();
		expect(screen.queryByText("outdated")).toBeNull();
		expect(screen.getByTestId("symbol-slider.horizontal.3")).toBeTruthy();
		expect(screen.queryByTestId("symbol-signpost.right")).toBeNull();
		expect(screen.queryByTestId("row-actions")).toBeNull();
	});

	it("marks an open proposal that is out of date", async () => {
		mockProposal = {
			...fakeSetup(),
			stale: { reason: "nameTaken", name: "T3 factory" },
		};
		await wrap(<ItemRow item={setupItem} now={NOW} />);
		expect(screen.getByText("outdated")).toBeTruthy();
	});

	it("shows the kind while the proposal loads", async () => {
		await wrap(<ItemRow item={setupItem} now={NOW} />);
		expect(screen.getByText("setup")).toBeTruthy();
		expect(screen.queryByText(/changes/)).toBeNull();
	});

	it("keeps the section symbol on other kinds", async () => {
		await wrap(<ItemRow item={item()} now={NOW} />);
		expect(screen.getByTestId("symbol-arrow.triangle.merge")).toBeTruthy();
		expect(screen.queryByText("setup")).toBeNull();
	});
});

it("shows a permission's command instead of the shared question (APP-1838)", async () => {
	await wrap(
		<ItemRow
			item={item({
				section: "choice",
				kind: "permission",
				question: "Toestaan?",
				details: "pnpm verify\npnpm build",
				options: [{ label: "Sta toe" }, { label: "Weiger" }],
			})}
			now={NOW}
		/>,
	);
	expect(screen.getByText("pnpm verify")).toBeTruthy();
	expect(screen.queryByText("Toestaan?")).toBeNull();
});

describe("the issues on a row (APP-1993)", () => {
	const issue = (n: number) => ({
		kind: "issue" as const,
		provider: "Linear",
		externalId: `APP-${n}`,
		url: `https://linear.app/appelent/issue/APP-${n}`,
	});

	it("shows the first key and a count, read out with the count", async () => {
		await wrap(
			<ItemRow
				item={item({
					title: "Testronde 3",
					refs: Array.from({ length: 12 }, (_, i) => issue(i + 1)),
				})}
				now={NOW}
			/>,
		);
		expect(screen.getByText("APP-1")).toBeTruthy();
		expect(screen.getByText("+11")).toBeTruthy();
		expect(screen.getByTestId("row-issues").props.accessibilityLabel).toMatch(
			/APP-1.*11/,
		);
	});

	it("shows no ID on a row without an issue", async () => {
		await wrap(
			<ItemRow
				item={item({ id: "k57abcdef123456", displayId: "123456", refs: [] })}
				now={NOW}
			/>,
		);
		expect(screen.queryByTestId("row-issues")).toBeNull();
		expect(screen.queryByText("123456")).toBeNull();
	});
});

it("shows the auto chip while a default answer runs, and not after (APP-1623)", async () => {
	const running = item({
		defaultAnswer: { afterMinutes: 240, at: NOW + 2 * HOUR, ruleId: "r1" },
	});
	await wrap(<ItemRow item={running} now={NOW} />);
	expect(screen.getByText("auto 2h")).toBeTruthy();
	expect(screen.getByTestId("symbol-timer")).toBeTruthy();

	await screen.unmount();
	await wrap(<ItemRow item={running} now={NOW + 3 * HOUR} />);
	expect(screen.queryByTestId("default-chip")).toBeNull();
	await screen.unmount();
	await wrap(
		<ItemRow
			item={item({ defaultAnswer: { afterMinutes: 60, ignored: "noRule" } })}
			now={NOW}
		/>,
	);
	expect(screen.queryByTestId("default-chip")).toBeNull();
});
