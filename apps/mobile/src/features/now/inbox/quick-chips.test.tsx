import {
	applyFilters,
	type FilterFacts,
	facets,
	type InboxFilters,
	NO_FILTERS,
} from "@helm/core/filters";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Text } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { FilteredEmpty } from "./filtered-empty";
import { QuickChips } from "./quick-chips";

jest.mock("expo-symbols", () => {
	const { View } = jest.requireActual("react-native");
	return {
		SymbolView: ({ name }: { name: string }) => (
			<View testID={`symbol-${name}`} />
		),
	};
});

const NOW = Date.UTC(2026, 11, 22, 12);
const DAY = 86_400_000;

const ROWS: FilterFacts[] = [
	{
		section: "merge",
		blocksWork: true,
		createdAt: NOW - 2 * DAY,
		source: "Claude Code",
		text: ["Merge APP-1"],
	},
	{
		section: "merge",
		blocksWork: false,
		createdAt: NOW - 1000,
		source: "Claude Code",
		text: ["Merge APP-2"],
	},
	{
		section: "design",
		blocksWork: true,
		createdAt: NOW - 1000,
		source: "Linear",
		text: ["Design APP-3"],
	},
];

/** The Beslissen list in miniature: chips, the count and the empty state. */
function Harness({ initial = NO_FILTERS }: { initial?: InboxFilters }) {
	const [filters, setFilters] = useState(initial);
	const shown = applyFilters(ROWS, (row) => row, filters, "", NOW);
	return (
		<LocaleProvider config={i18nConfig}>
			<QuickChips
				total={ROWS.length}
				filters={filters}
				facets={facets(ROWS, filters, "", NOW)}
				onChange={setFilters}
			/>
			<Text testID="shown">{shown.length}</Text>
			{shown.length === 0 ? (
				<FilteredEmpty
					hidden={ROWS.length}
					onClear={() => setFilters(NO_FILTERS)}
				/>
			) : null}
		</LocaleProvider>
	);
}

it("combines a kind with Blocking, and All clears both", async () => {
	await render(<Harness />);
	expect(screen.getByTestId("shown")).toHaveTextContent("3");

	await fireEvent.press(screen.getByText("Blocking 2"));
	expect(screen.getByTestId("shown")).toHaveTextContent("2");
	// The kind counts follow the Blocking filter.
	await fireEvent.press(screen.getByText("Merge 1"));
	expect(screen.getByTestId("shown")).toHaveTextContent("1");

	await fireEvent.press(screen.getByText("All 3"));
	expect(screen.getByTestId("shown")).toHaveTextContent("3");
});

it("shows the other filters as removable chips", async () => {
	await render(
		<Harness initial={{ ...NO_FILTERS, age: "day", sources: ["Linear"] }} />,
	);
	expect(screen.getByText("Nothing matches these filters")).toBeTruthy();
	expect(
		screen.getByText("Your filters and search hide 3 items."),
	).toBeTruthy();

	await fireEvent.press(screen.getByLabelText("Remove filter Source: Linear"));
	expect(screen.getByTestId("shown")).toHaveTextContent("1");
	expect(screen.queryByText("Nothing matches these filters")).toBeNull();
	expect(screen.getByText("Waiting > 1 day")).toBeTruthy();
});

it("clears every filter from the empty state", async () => {
	await render(
		<Harness
			initial={{ ...NO_FILTERS, blocking: "no", sections: ["design"] }}
		/>,
	);
	await fireEvent.press(screen.getByText("Clear filters"));
	expect(screen.getByTestId("shown")).toHaveTextContent("3");
});
