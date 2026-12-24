import { NO_FILTERS } from "@helm/core/filters";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { behalfScenario, demoState, type HelmState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider } from "../answering/answer-queue";
import { resetFilterStore, setFilters } from "./filter-store";
import { InboxList } from "./InboxList";
import type { ListSource } from "./rows";

vi.mock("@tanstack/react-router", () => ({
	Link: ({
		children,
		to,
		"aria-describedby": describedBy,
	}: {
		children: ReactNode;
		to?: string;
		"aria-describedby"?: string;
	}) => (
		<a href={to} aria-describedby={describedBy}>
			{children}
		</a>
	),
	useNavigate: () => () => {},
	useParams: () => ({}),
}));

// The filters persist per device; keep them in memory for the test.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
	getItem: (key: string) => store.get(key) ?? null,
	setItem: (key: string, value: string) => store.set(key, value),
	removeItem: (key: string) => store.delete(key),
});

afterEach(() => {
	act(() => resetFilterStore());
	store.clear();
});

function renderNow(
	userId = "user_stub",
	source: ListSource = "now",
	state: HelmState = demoState(Date.now()),
) {
	const api = createFakeHelm(state, { latencyMs: 0 });
	return render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession({ userId })}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						<InboxList source={source} />
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
}

async function search(text: string) {
	const input = await screen.findByRole("searchbox");
	act(() => {
		fireEvent.change(input, { target: { value: text } });
	});
	return input as HTMLInputElement;
}

it("shows the filtered empty state and clears it with Wis filters", async () => {
	renderNow();
	const input = await search("zzz-past-nergens-bij");
	expect(
		await screen.findByText("Niets past bij deze filters"),
	).toBeInTheDocument();
	expect(screen.getByText(/0 van \d+ wachten op jou/)).toBeInTheDocument();

	act(() => {
		fireEvent.click(screen.getByRole("button", { name: "Wis filters" }));
	});
	expect(screen.queryByText("Niets past bij deze filters")).toBeNull();
	expect(input.value).toBe("");
});

it("combines a filter with search, shows it as a chip and saves it", async () => {
	renderNow();
	await screen.findByRole("searchbox");
	act(() => {
		fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
	});
	const panel = await screen.findByRole("dialog");
	const blocking = within(panel).getByRole("radiogroup", {
		name: "Blokkeert werk",
	});
	act(() => {
		fireEvent.click(within(blocking).getByLabelText(/^Ja/));
	});

	// The chip, the "filtered" header and the saved filters follow at once.
	expect(
		screen.getByRole("button", { name: "Verwijder filter Blokkeert werk" }),
	).toBeInTheDocument();
	expect(
		screen.getByText(/van \d+ wachten op jou.*gefilterd/),
	).toBeInTheDocument();
	expect(
		JSON.parse(store.get("helm.filters.v1.user_stub.now") ?? "{}"),
	).toMatchObject({
		blocking: "yes",
	});

	// Search narrows within the filter; nothing left shows the empty state.
	await search("zzz-past-nergens-bij");
	expect(
		await screen.findByText("Niets past bij deze filters"),
	).toBeInTheDocument();

	act(() => {
		fireEvent.click(screen.getAllByRole("button", { name: "Wis alles" })[0]);
	});
	expect(
		screen.queryByRole("button", { name: "Verwijder filter Blokkeert werk" }),
	).toBeNull();
});

it("keeps each account's filters apart on one device", async () => {
	act(() => setFilters("user_stub", "now", { ...NO_FILTERS, blocking: "yes" }));
	renderNow("user_other");
	await screen.findByRole("searchbox");
	expect(
		screen.queryByRole("button", { name: "Verwijder filter Blokkeert werk" }),
	).toBeNull();
	expect(store.get("helm.filters.v1.user_stub.now")).toContain("yes");
});

it("finds an item by any linked issue and names its issues on the focused link (APP-1993)", async () => {
	renderNow("user_stub", "test");
	await search("APP-507");
	const link = await screen.findByRole("link", {
		name: "Fairway web: inloggen met testaccount",
	});
	expect(link).toHaveAccessibleDescription("Issues APP-505 en nog 3");
});

it("shows the quiet Namens jou row on Nu without counting it as waiting (N1)", async () => {
	const now = Date.now();
	const state = behalfScenario(demoState(now), now);
	const { unmount } = renderNow("user_stub", "now", {
		...state,
		answers: state.answers.filter(
			(a) => a.via !== "delegate" && a.via !== "default",
		),
		reversedAnswers: [],
	});
	await screen.findByRole("searchbox");
	expect(screen.queryByRole("region", { name: "Namens jou" })).toBeNull();
	const without = screen.getByText(/\d+ wachten op jou/).textContent;
	unmount();

	renderNow("user_stub", "now", state);
	const row = await screen.findByRole("region", { name: "Namens jou" });
	expect(within(row).getByText("2 namens jou beantwoord")).toBeInTheDocument();
	expect(
		within(row).getByText(/^Laatste: Keuzes APP-1388 door Claude HoE,/),
	).toBeInTheDocument();
	expect(within(row).getByRole("link", { name: "Bekijk" })).toHaveAttribute(
		"href",
		"/beantwoord",
	);
	expect(screen.getByText(/\d+ wachten op jou/).textContent).toBe(without);
});

it("hides the quiet row outside Nu", async () => {
	const now = Date.now();
	renderNow("user_stub", "choice", behalfScenario(demoState(now), now));
	await screen.findByRole("searchbox");
	expect(screen.queryByRole("region", { name: "Namens jou" })).toBeNull();
});
