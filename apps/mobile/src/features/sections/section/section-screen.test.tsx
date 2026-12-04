import type { Connection } from "@helm/core/connections";
import type { SourceView } from "@helm/core/sources";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { SectionScreen } from "./section-screen";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("../../items/row/item-row", () => ({ ItemRow: () => null }));
jest.mock("../triaged/triaged-list", () => ({ TriagedList: () => null }));

let mockSources: SourceView[] | undefined = [];
let mockConnections: Connection[] = [];
jest.mock("../../../data/helm-data", () => ({
	useItems: () => [],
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

function renderSection(section: "new" | "triaged") {
	return render(
		<LocaleProvider config={i18nConfig}>
			<SectionScreen section={section} />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	jest.clearAllMocks();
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
