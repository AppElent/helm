import type { Answer, ItemRef } from "@helm/core/items";
import { render, screen } from "@testing-library/react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { AnsweredScreen } from "./answered-screen";

const mockAt = new Date(2026, 11, 4, 15, 14).getTime();
const AT = mockAt;
const issue = (externalId: string): ItemRef => ({
	kind: "issue",
	provider: "Linear",
	externalId,
	url: `https://linear.app/appelent/issue/${externalId}`,
});
const answer = (id: string, title: string, refs: ItemRef[]): Answer => ({
	id,
	itemId: `k57${id}abcdef`,
	item: {
		title,
		displayId: refs[0]?.externalId ?? "abcdef",
		refs,
		section: "choice",
		kind: "choice",
	},
	choice: "Helm",
	at: AT,
	deliveries: [],
});

let mockAnswers: Answer[] = [];
jest.mock("../../../data/helm-data", () => ({
	useAnswers: () => mockAnswers,
}));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("../../../ui/use-now", () => ({ useNow: () => mockAt + 60_000 }));

// APP-2003: History names an item by its issues; without one, only its title.
it("shows the issues under each answer, and no short id without one", async () => {
	mockAnswers = [
		answer("a", "No issue", []),
		answer("b", "One issue", [issue("APP-1")]),
		answer("c", "Several issues", [
			issue("APP-1"),
			issue("APP-2"),
			issue("APP-3"),
		]),
	];
	await render(
		<LocaleProvider config={i18nConfig}>
			<AnsweredScreen />
		</LocaleProvider>,
	);
	const time = new Date(AT).toLocaleTimeString("en", {
		hour: "2-digit",
		minute: "2-digit",
	});
	expect(screen.getByText(`Helm · ${time}`)).toBeTruthy();
	expect(screen.getByText(`Helm · ${time} · APP-1`)).toBeTruthy();
	expect(screen.getByText(`Helm · ${time} · APP-1 +2`)).toBeTruthy();
	expect(screen.queryByText(/abcdef/)).toBeNull();
});
