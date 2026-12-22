import type { ItemRef } from "@helm/core/items";
import { render, screen } from "@testing-library/react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import type { QueuedAnswer } from "./answer-queue-state";
import { AnswerToast } from "./answer-toast";

jest.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const issue = (externalId: string): ItemRef => ({
	kind: "issue",
	provider: "Linear",
	externalId,
	url: `https://linear.app/appelent/issue/${externalId}`,
});

const entry = (refs: ItemRef[], title = "Pick a name"): QueuedAnswer => ({
	key: "k",
	input: { itemId: "k57abcdef123456", choiceIndex: 0, itemVersion: 1 },
	choice: "Helm",
	subject: { title, refs },
	confirms: false,
	deadline: Date.now() + 5_000,
	paused: false,
	phase: "undo",
});

const show = (queued: QueuedAnswer) =>
	render(
		<LocaleProvider config={i18nConfig}>
			<AnswerToast
				entry={queued}
				onUndo={() => {}}
				onRetry={() => {}}
				onNote={() => {}}
			/>
		</LocaleProvider>,
	);

// APP-2003: the toast names the item by its issues, else by its title.
it("names an item without an issue by its title, never a short id", async () => {
	await show(
		entry([], "Share the shopping list with housemates, including invites"),
	);
	expect(
		screen.getByText("Helm · Share the shopping list with housemates…"),
	).toBeTruthy();
	expect(screen.queryByText(/123456/)).toBeNull();
});

it("names an item by its one issue", async () => {
	await show(entry([issue("APP-1")]));
	expect(screen.getByText("Helm · APP-1")).toBeTruthy();
});

it("names an item with several issues as the row does", async () => {
	await show(entry([issue("APP-1"), issue("APP-2"), issue("APP-3")]));
	expect(screen.getByText("Helm · APP-1 +2")).toBeTruthy();
});
