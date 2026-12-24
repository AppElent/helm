// "Namens jou" on an item (designs/delegation/delegation_final.md N3, N4,
// N4a, N6, D1, D2): reversing through the 5 s undo, and the default callouts.
import type { Answer, Item } from "@helm/core/view";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HelmDataProvider, useHelm } from "../../lib/helm";
import type { HelmApi, HelmSnapshot } from "../../lib/helm/api";
import { createFakeHelm } from "../../lib/helm/fake";
import { behalfScenario, demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider, UNDO_MS } from "../answering/answer-queue";
import { Toaster } from "../answering/toaster";
import {
	DefaultFootnote,
	DefaultRunning,
	useDefaultRule,
} from "../item/DefaultAnswer";
import { Answered, ReversedGroup } from "./Answered";
import { BehalfBlock } from "./BehalfAnswer";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, to }: { children: ReactNode; to?: string }) => (
		<a href={to}>{children}</a>
	),
	useNavigate: () => () => {},
}));

beforeEach(() => {
	// jsdom has no modal dialogs.
	HTMLDialogElement.prototype.showModal = vi.fn(function (
		this: HTMLDialogElement,
	) {
		this.open = true;
	});
	HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
		this.open = false;
	});
});
afterEach(() => vi.useRealTimers());

function Block({ itemId }: { itemId: string }) {
	const snapshot = useHelm();
	const item = snapshot?.allItems.find((i) => i.id === itemId);
	const answer = snapshot?.answers.find(
		(a) => a.itemId === itemId && !a.reversed,
	);
	if (!item || !answer) return null;
	return <BehalfBlock answer={answer} item={item} />;
}

/** Beantwoord's "Teruggedraaid" group, from the snapshot's Namens jou rows. */
function Reversed() {
	const rows = useHelm()?.behalf.filter((row) => row.answer.reversed);
	return rows ? <ReversedGroup rows={rows} /> : null;
}

function Running({ item }: { item: Item }) {
	const rule = useDefaultRule(item.defaultAnswer);
	return rule ? <DefaultRunning item={item} rule={rule} /> : null;
}

function setup(
	children: ReactNode | ((item: (id: string) => Item) => ReactNode),
) {
	const now = Date.now();
	const state = behalfScenario(demoState(now), now);
	const item = (id: string) => state.items.find((i) => i.id === id) as Item;
	const api = createFakeHelm(state, { latencyMs: 0, deliveryMs: 0 });
	const reverse = vi.spyOn(api, "reverse");
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						{typeof children === "function" ? children(item) : children}
						<Toaster />
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
	return { reverse };
}

async function openReverse() {
	const button = await screen.findByRole("button", { name: "Terugdraaien" });
	expect(button).toHaveAttribute("aria-keyshortcuts", "R");
	act(() => {
		fireEvent.click(button);
	});
	return screen.getByRole("dialog");
}

/**
 * A failed replacement past both 50-row Answered pages: only its Namens jou
 * row, without deliveries as on the server, still names it.
 */
function pastPagesApi(): HelmApi {
	const now = Date.now();
	const seeded = behalfScenario(demoState(now), now);
	const state = {
		...seeded,
		answers: seeded.answers.map((answer) =>
			answer.id === "ans-beh-sort-2"
				? {
						...answer,
						deliveries: [
							{
								id: "del-sort-2",
								action: "callback.notify" as const,
								provider: "webhook" as const,
								target: "callback",
								state: "failed" as const,
								at: now,
								lastError: "502",
							},
						],
					}
				: answer,
		),
	};
	const fake = createFakeHelm(state, { latencyMs: 0, deliveryMs: 0 });
	// As past both 50-row pages: neither list holds the replacement.
	const away = (answers: Answer[]) =>
		answers.filter((answer) => answer.id !== "ans-beh-sort-2");
	let source: HelmSnapshot | undefined;
	let paged: HelmSnapshot | undefined;
	const api: HelmApi = {
		...fake,
		getSnapshot: () => {
			const next = fake.getSnapshot();
			if (next !== source) {
				source = next;
				// `listBehalf` carries no deliveries, as on the server.
				paged = next && {
					...next,
					answers: away(next.answers),
					behalf: next.behalf.map((row) => ({
						...row,
						replacement: row.replacement && {
							...row.replacement,
							deliveries: [],
						},
					})),
				};
			}
			return paged;
		},
		watchBehalfAnswered: (listener) =>
			fake.watchBehalfAnswered((answers) => listener(answers && away(answers))),
	};
	return api;
}

function AnsweredAt({
	api,
	a,
	behalf = true,
}: {
	api: HelmApi;
	a?: string;
	behalf?: boolean;
}) {
	return (
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						<Answered behalf={behalf || undefined} a={a} />
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>
	);
}

describe("reversing an answer given on your behalf", () => {
	it("says who answered, and keeps the agent's choice out of reach", async () => {
		setup(<Block itemId="beh-units" />);
		expect(
			await screen.findByText(
				/^Namens jou beantwoord door Claude HoE, Kilo's, terugdraaien kan tot /,
			),
		).toBeInTheDocument();
		const dialog = await openReverse();
		const chosen = within(dialog)
			.getByText("gekozen door Claude HoE")
			.closest("li");
		expect(chosen).toHaveAttribute("aria-disabled", "true");
		expect(within(chosen as HTMLElement).queryByRole("button")).toBeNull();
		// One "Kies" per other option, plus "Later beslissen".
		expect(
			within(dialog).getAllByRole("button", { name: "Kies" }),
		).toHaveLength(2);
	});

	it("warns that the agent already acted (N4a)", async () => {
		setup(<Block itemId="beh-units" />);
		const dialog = await openReverse();
		expect(within(dialog).getByRole("note")).toHaveTextContent(
			/^De agent heeft al gehandeld: PR #431 geopend om /,
		);
	});

	it("reverses after 5 seconds, with the chosen option and the note", async () => {
		const { reverse } = setup(<Block itemId="beh-units" />);
		const dialog = await openReverse();
		vi.useFakeTimers();
		act(() => {
			fireEvent.change(within(dialog).getByRole("textbox"), {
				target: { value: "Liever ponden" },
			});
		});
		act(() => {
			fireEvent.keyDown(window, { key: "1" });
		});
		expect(screen.getByText("Teruggedraaid · Ponden")).toBeInTheDocument();
		expect(
			screen.getByText("Gaat over 5 s naar OpenBot · Head of Engineering"),
		).toBeInTheDocument();
		await act(async () => vi.advanceTimersByTime(UNDO_MS - 1));
		expect(reverse).not.toHaveBeenCalled();
		await act(async () => vi.advanceTimersByTime(1));
		expect(reverse).toHaveBeenCalledWith(
			expect.objectContaining({
				answerId: "ans-beh-units",
				optionId: "1",
				note: "Liever ponden",
			}),
		);
	});

	it("sends nothing when the reversal is undone", async () => {
		const { reverse } = setup(<Block itemId="beh-units" />);
		const dialog = await openReverse();
		vi.useFakeTimers();
		act(() => {
			fireEvent.click(
				within(dialog).getAllByRole("button", { name: "Kies" })[1],
			);
		});
		act(() => {
			fireEvent.click(screen.getByRole("button", { name: "Ongedaan" }));
		});
		await act(async () => vi.advanceTimersByTime(UNDO_MS * 2));
		expect(reverse).not.toHaveBeenCalled();
	});

	it("puts the item back in Nu with Later beslissen", async () => {
		const { reverse } = setup(<Block itemId="beh-units" />);
		const dialog = await openReverse();
		vi.useFakeTimers();
		act(() => {
			fireEvent.click(
				within(dialog).getByRole("button", { name: "Later beslissen" }),
			);
		});
		expect(screen.getByText(/^Terug in Nu · /)).toBeInTheDocument();
		// Its own text: no answer goes to the agent.
		expect(
			screen.getByText(
				"Over 5 s · OpenBot · Head of Engineering krijgt geen nieuw antwoord",
			),
		).toBeInTheDocument();
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(reverse).toHaveBeenCalledWith(
			expect.objectContaining({ answerId: "ans-beh-units", later: true }),
		);
	});

	it("sends no note with Later beslissen, and says so before", async () => {
		const { reverse } = setup(<Block itemId="beh-units" />);
		const dialog = await openReverse();
		expect(within(dialog).queryByText(/Je notitie gaat niet mee/)).toBeNull();
		vi.useFakeTimers();
		act(() => {
			fireEvent.change(within(dialog).getByRole("textbox"), {
				target: { value: "Liever later" },
			});
		});
		expect(
			within(dialog).getByText(
				"Het item komt terug in Nu. Je notitie gaat niet mee.",
			),
		).toBeInTheDocument();
		act(() => {
			fireEvent.click(
				within(dialog).getByRole("button", { name: "Later beslissen" }),
			);
		});
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(reverse).toHaveBeenCalledWith(
			expect.objectContaining({ later: true, note: undefined }),
		);
	});

	it("keeps the reversed answer after Later beslissen and an own answer", async () => {
		const now = Date.now();
		const state = behalfScenario(demoState(now), now);
		const api = createFakeHelm(state, { latencyMs: 0, deliveryMs: 0 });
		const item = state.items.find((i) => i.id === "beh-units") as Item;
		await api.reverse({
			answerId: "ans-beh-units",
			itemVersion: item.version,
			later: true,
		});
		await api.answer({ itemId: item.id, optionId: item.options[0]?.id ?? "" });
		const own = api
			.getSnapshot()
			?.answers.find((a) => a.itemId === item.id && !a.reversed);
		if (!own) throw new Error("Missing the own answer");
		// The detail must find the history through `items.get`, not `reverses`.
		expect(own.reverses).toBeUndefined();
		render(<AnsweredAt api={api} a={own.id} behalf={false} />);
		const detail = await screen.findByRole("article");
		expect(
			await within(detail).findByText("teruggedraaid"),
		).toBeInTheDocument();
	});

	it("shows no plain answer while the reversal history loads", async () => {
		const now = Date.now();
		const state = behalfScenario(demoState(now), now);
		const fake = createFakeHelm(state, { latencyMs: 0, deliveryMs: 0 });
		const item = state.items.find((i) => i.id === "beh-units") as Item;
		await fake.reverse({
			answerId: "ans-beh-units",
			itemVersion: item.version,
			later: true,
		});
		await fake.answer({ itemId: item.id, optionId: item.options[0]?.id ?? "" });
		const own = fake
			.getSnapshot()
			?.answers.find((a) => a.itemId === item.id && !a.reversed);
		if (!own) throw new Error("Missing the own answer");
		let release = () => {};
		const api: HelmApi = {
			...fake,
			watchReversed: (itemId, listener) => {
				let stop = () => {};
				release = () => {
					stop = fake.watchReversed(itemId, listener);
				};
				return () => stop();
			},
		};
		render(<AnsweredAt api={api} a={own.id} behalf={false} />);
		const detail = await screen.findByRole("article");
		expect(
			within(detail).getByRole("status", { name: "Items laden" }),
		).toBeInTheDocument();
		expect(within(detail).queryByText("Jouw antwoord")).toBeNull();
		// Nothing below the history shows yet, so nothing moves when it lands.
		expect(within(detail).queryByText(/Wat Helm ermee deed/)).toBeNull();
		expect(within(detail).queryByRole("button")).toBeNull();
		act(() => release());
		expect(
			await within(detail).findByText("teruggedraaid"),
		).toBeInTheDocument();
		expect(within(detail).queryByRole("status")).toBeNull();
		expect(within(detail).getByText(/Wat Helm ermee deed/)).toBeInTheDocument();
	});

	it("holds the body until the item's notes load too", async () => {
		const now = Date.now();
		const state = behalfScenario(demoState(now), now);
		const fake = createFakeHelm(state, { latencyMs: 0, deliveryMs: 0 });
		const item = state.items.find((i) => i.id === "beh-units") as Item;
		await fake.reverse({
			answerId: "ans-beh-units",
			itemVersion: item.version,
			later: true,
		});
		// Back in Nu, the user sends a note before answering.
		await fake.addNote({ itemId: item.id, text: "Eerst even checken" });
		await fake.answer({ itemId: item.id, optionId: item.options[0]?.id ?? "" });
		const own = fake
			.getSnapshot()
			?.answers.find((a) => a.itemId === item.id && !a.reversed);
		if (!own) throw new Error("Missing the own answer");
		let loaded = false;
		let notify = () => {};
		const api: HelmApi = {
			...fake,
			getNotes: (itemId) => (loaded ? fake.getNotes(itemId) : undefined),
			watchNotes: (itemId, listener) => {
				notify = listener;
				return fake.watchNotes(itemId, listener);
			},
		};
		render(<AnsweredAt api={api} a={own.id} behalf={false} />);
		const detail = await screen.findByRole("article");
		// The history is in; the notes are not: nothing below shows yet.
		expect(
			within(detail).getByRole("status", { name: "Items laden" }),
		).toBeInTheDocument();
		expect(within(detail).queryByText(/Wat Helm ermee deed/)).toBeNull();
		act(() => {
			loaded = true;
			notify();
		});
		expect(
			await within(detail).findByText("Eerst even checken"),
		).toBeInTheDocument();
		expect(within(detail).getByText(/Wat Helm ermee deed/)).toBeInTheDocument();
		expect(within(detail).queryByRole("status")).toBeNull();
	});

	it("opens what replaced a reversal as an answer, a Later one as the item", async () => {
		const now = Date.now();
		const state = behalfScenario(demoState(now), now);
		const api = createFakeHelm(state, { latencyMs: 0, deliveryMs: 0 });
		const item = state.items.find((i) => i.id === "beh-units") as Item;
		await api.reverse({
			answerId: "ans-beh-units",
			itemVersion: item.version,
			later: true,
		});
		render(
			<LocaleProvider config={i18nConfig} initialLocale="nl">
				<HelmDataProvider api={api}>
					<Reversed />
				</HelmDataProvider>
			</LocaleProvider>,
		);
		const group = await screen.findByRole("region", { name: "Teruggedraaid" });
		const later = await within(group).findByRole("link", { name: item.title });
		expect(later).toHaveAttribute("href", "/i/$itemId");
		const replaced = within(group)
			.getAllByRole("link")
			.filter((link) => link !== later);
		expect(replaced.length).toBeGreaterThan(0);
		for (const link of replaced) {
			expect(link).toHaveAttribute("href", "/beantwoord");
		}
	});

	it("loads a replacement past both answered pages with its failed delivery", async () => {
		render(<AnsweredAt api={pastPagesApi()} a="ans-beh-sort-2" />);
		expect(
			await screen.findByRole("button", { name: "Opnieuw versturen" }),
		).toBeInTheDocument();
	});

	it("waits for such a replacement in the detail pane only, keeping the list", async () => {
		const base = pastPagesApi();
		let release = () => {};
		const api: HelmApi = {
			...base,
			watchItemAnswer: (itemId, listener) => {
				let stop = () => {};
				release = () => {
					stop = base.watchItemAnswer(itemId, listener);
				};
				return () => stop();
			},
		};
		render(<AnsweredAt api={api} a="ans-beh-sort-2" />);
		const group = await screen.findByRole("region", { name: "Teruggedraaid" });
		const status = screen.getByRole("status", { name: "Items laden" });
		// The list keeps its rows (and so its scroll); only the detail waits.
		expect(group).toBeInTheDocument();
		expect(screen.getAllByRole("status", { name: "Items laden" })).toHaveLength(
			1,
		);
		expect(group.closest("div.min-w-0")).toHaveClass("hidden", "xl:block");
		expect(status.closest("div.min-w-0")).not.toHaveClass("hidden");
		act(() => release());
		expect(
			await screen.findByRole("button", { name: "Opnieuw versturen" }),
		).toBeInTheDocument();
		expect(screen.queryByRole("status", { name: "Items laden" })).toBeNull();
	});

	it("offers no Resend for such a replacement until it loads again", async () => {
		const base = pastPagesApi();
		let release = () => {};
		let watches = 0;
		const api: HelmApi = {
			...base,
			// The second watch answers late, as a fresh query would.
			watchItemAnswer: (itemId, listener) => {
				watches += 1;
				if (watches === 1) return base.watchItemAnswer(itemId, listener);
				let stop = () => {};
				release = () => {
					stop = base.watchItemAnswer(itemId, listener);
				};
				return () => stop();
			},
		};
		const view = render(<AnsweredAt api={api} a="ans-beh-sort-2" />);
		await screen.findByRole("button", { name: "Opnieuw versturen" });
		view.rerender(<AnsweredAt api={api} />);
		view.rerender(<AnsweredAt api={api} a="ans-beh-sort-2" />);
		expect(
			screen.queryByRole("button", { name: "Opnieuw versturen" }),
		).toBeNull();
		act(() => release());
		expect(
			await screen.findByRole("button", { name: "Opnieuw versturen" }),
		).toBeInTheDocument();
	});

	it("says reversing has passed after 24 hours (N6)", async () => {
		setup(<Block itemId="app-1360" />);
		expect(
			await screen.findByText(/^Terugdraaien kon tot /),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Terugdraaien" })).toBeNull();
	});
});

describe("the recommendation after a wait", () => {
	it("counts down to Helm's answer and names the rule (D1)", async () => {
		setup((item) => <Running item={item("beh-default")} />);
		expect(await screen.findByRole("note")).toHaveTextContent(
			/^Helm kiest “Rustdag voorstellen” om .+ als jij niet eerder antwoordt \(over 4[67] min\)\. Regel: Advies na 2 uur\.$/,
		);
	});

	it("explains why Helm waits when no rule allows the default (D2)", () => {
		setup(<DefaultFootnote afterMinutes={60} />);
		expect(
			screen.getByText(/^De agent vroeg om een standaardantwoord na /),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Regel maken" })).toHaveAttribute(
			"href",
			"/instellingen",
		);
	});
});
