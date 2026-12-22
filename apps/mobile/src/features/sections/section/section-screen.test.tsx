import type { Connection } from "@helm/core/connections";
import type { Item } from "@helm/core/items";
import type { SourceView } from "@helm/core/sources";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { SectionScreen } from "./section-screen";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
jest.mock("expo-secure-store", () => ({
	getItem: () => null,
	setItem: () => undefined,
}));
jest.mock("../../items/row/item-row", () => {
	const { Text } = require("react-native");
	return { ItemRow: ({ item }: { item: Item }) => <Text>{item.title}</Text> };
});
jest.mock("../triaged/triaged-list", () => {
	const { Pressable, Text, View } = require("react-native");
	const actual = jest.requireActual("../triaged/triaged-list");
	return {
		segmentRows: actual.segmentRows,
		TriagedList: ({
			items,
			segment,
			onSegment,
			empty,
		}: {
			items: Item[];
			segment: "unsure" | "all";
			onSegment: (segment: "unsure" | "all") => void;
			empty?: React.ReactNode;
		}) => {
			const shown = actual.segmentRows(items, segment) as Item[];
			return (
				<View>
					<Text>{`segment:${segment}`}</Text>
					<Pressable
						accessibilityRole="button"
						onPress={() => onSegment("all")}
					>
						<Text>Alles</Text>
					</Pressable>
					{shown.length === 0 && empty ? (
						empty
					) : (
						<Text>{shown.map((item) => item.title).join(", ")}</Text>
					)}
				</View>
			);
		},
	};
});

let mockItems: Item[] = [];
let mockSources: SourceView[] | undefined = [];
let mockConnections: Connection[] = [];
jest.mock("../../../data/helm-data", () => ({
	useItems: () => mockItems,
	useAnswers: () => [],
	useSources: () => mockSources,
	useConnections: () => ({
		connections: mockConnections,
		agents: [],
		perItemCallbacks: 0,
		mcpUrl: "",
	}),
}));

const linear = {
	id: "conn_lin",
	kind: "issues",
	provider: "Linear",
} as unknown as Connection;

const source: SourceView = {
	id: "src_1",
	connectionId: "conn_lin",
	name: "Nieuw",
	enabled: true,
	section: "new",
	filter: {},
	openCount: 0,
	createdAt: 1,
};

const item = (over: Partial<Item>): Item =>
	({
		id: over.title,
		displayId: "HLM-1",
		section: "hands",
		status: "open",
		title: "",
		blocksWork: false,
		createdAt: Date.now() - 60_000,
		origin: { type: "mcp", client: "Claude Code" },
		refs: [],
		options: [],
		...over,
	}) as unknown as Item;

function renderSection(section: "new" | "triaged" | "hands") {
	return render(
		<LocaleProvider config={i18nConfig}>
			<SectionScreen section={section} />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	jest.clearAllMocks();
	mockItems = [];
	mockSources = [];
	mockConnections = [linear];
});

it("says Nieuw has no source and opens the issues connection (W9h)", async () => {
	await renderSection("new");
	expect(screen.getByText("New has no source yet")).toBeTruthy();
	await fireEvent.press(screen.getByRole("button", { name: "Create source" }));
	expect(mockPush).toHaveBeenCalledWith({
		pathname: "/instellingen/verbindingen/[connectionId]",
		params: { connectionId: "conn_lin" },
	});
});

it("offers a connection first when there is no issues connection", async () => {
	mockConnections = [];
	await renderSection("triaged");
	expect(screen.getByText("Triaged has no source yet")).toBeTruthy();
	await fireEvent.press(screen.getByRole("button", { name: "+ Connection" }));
	expect(mockPush).toHaveBeenCalledWith("/instellingen/verbindingen");
});

it("shows the plain empty list once a source fills the section", async () => {
	mockSources = [source];
	await renderSection("new");
	expect(screen.queryByText("New has no source yet")).toBeNull();
});

it("waits for the sources before saying there is none", async () => {
	mockSources = undefined;
	await renderSection("new");
	expect(screen.queryByText("New has no source yet")).toBeNull();
});

describe("search and filters (APP-1976)", () => {
	beforeEach(() => {
		mockItems = [
			item({ title: "Zet de sleutel", app: "Foundry" }),
			item({ title: "Koppel de agenda", app: "Gather" }),
			item({ title: "Elders", section: "test" }),
		];
	});

	it("narrows the section with the search and says so", async () => {
		await renderSection("hands");
		expect(screen.getByText("Zet de sleutel")).toBeTruthy();
		expect(screen.queryByText("Elders")).toBeNull();
		await fireEvent.changeText(
			screen.getByLabelText("Search title and details"),
			"agenda",
		);
		expect(screen.queryByText("Zet de sleutel")).toBeNull();
		expect(screen.getByText("Koppel de agenda")).toBeTruthy();
		expect(screen.getByText(/1 of 2/)).toBeTruthy();
	});

	it("offers a way out when nothing matches", async () => {
		await renderSection("hands");
		await fireEvent.changeText(
			screen.getByLabelText("Search title and details"),
			"nothing",
		);
		await fireEvent.press(
			screen.getByRole("button", { name: "Clear filters" }),
		);
		expect(screen.getByText("Zet de sleutel")).toBeTruthy();
	});

	it("hands Triaged only the matching items and keeps its segment", async () => {
		mockSources = [{ ...source, section: "triaged" }];
		mockItems = [
			item({ title: "Bug in Fairway", section: "triaged" }),
			item({
				title: "Nieuwe widget",
				section: "triaged",
				uncertainty: "noApp",
			} as Partial<Item>),
		];
		await renderSection("triaged");
		await fireEvent.press(screen.getByRole("button", { name: "Alles" }));
		await fireEvent.changeText(
			screen.getByLabelText("Search title and details"),
			"widget",
		);
		expect(screen.getByText("Nieuwe widget")).toBeTruthy();
		await fireEvent.changeText(
			screen.getByLabelText("Search title and details"),
			"nothing",
		);
		expect(screen.getByRole("button", { name: "Clear filters" })).toBeTruthy();
		await fireEvent.changeText(
			screen.getByLabelText("Search title and details"),
			"",
		);
		expect(screen.getByText("segment:all")).toBeTruthy();
		expect(screen.getByText("Bug in Fairway, Nieuwe widget")).toBeTruthy();
	});
});
