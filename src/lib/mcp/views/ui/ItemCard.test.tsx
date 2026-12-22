import type { App } from "@modelcontextprotocol/ext-apps";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxResult, ItemCardResult } from "../types";
import { Inbox } from "./Inbox";
import { ItemCard, UNDO_SECONDS } from "./ItemCard";

const NOW = Date.parse("2026-11-30T12:00:00Z");

const card: ItemCardResult = {
	view: "item",
	locale: "nl",
	helmUrl: "https://helm.example",
	canWrite: true,
	userName: "Eric",
	now: NOW,
	item: {
		id: "item_1",
		issues: { first: "APP-12", more: 0 },
		section: "choice",
		kind: "choice",
		status: "open",
		title: "Welke naam?",
		question: "Helm of Rudder?",
		why: "Jij kiest namen.",
		options: [
			{ label: "Helm" },
			{ label: "Rudder", consequence: "Nieuwe domeinnaam." },
		],
		recommended: 0,
		refs: [
			{
				kind: "issue",
				provider: "linear",
				externalId: "APP-12",
				url: "https://linear.app/appelent/issue/APP-12",
			},
		],
		links: [],
		blocksWork: true,
		agent: "T3",
		waitingSince: NOW - 26 * 3600_000,
		updatedAt: 1000,
		appOnly: false,
	},
};

const answered = (choiceIndex: number): ItemCardResult => ({
	...card,
	item: { ...card.item, status: "answered" },
	answer: {
		choice: card.item.options[choiceIndex]?.label ?? "",
		choiceIndex,
		at: NOW,
		via: "view",
		actions: ["issue.comment"],
	},
});

function stubApp(callServerTool: ReturnType<typeof vi.fn>) {
	return {
		callServerTool,
		updateModelContext: vi.fn().mockResolvedValue({}),
		openLink: vi.fn().mockResolvedValue({}),
	} as unknown as App & {
		updateModelContext: ReturnType<typeof vi.fn>;
		openLink: ReturnType<typeof vi.fn>;
	};
}

const ok = (structuredContent: unknown) => ({ content: [], structuredContent });
const refused = (code?: string) => ({
	isError: true,
	content: [],
	...(code ? { structuredContent: { error: { code } } } : {}),
});

async function waitOut() {
	await act(async () => {
		await vi.advanceTimersByTimeAsync(UNDO_SECONDS * 1000);
	});
	// Let the answer call and the reload that follows settle.
	await act(async () => {
		await vi.advanceTimersByTimeAsync(0);
	});
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe("ItemCard view", () => {
	it("shows the card in the user's language", () => {
		render(<ItemCard app={stubApp(vi.fn())} result={card} />);
		expect(screen.getByText("Helm · Keuzes")).toBeTruthy();
		expect(screen.getByText("wacht 26u")).toBeTruthy();
		expect(screen.getByText("blokkeert werk")).toBeTruthy();
		expect(screen.getByText("Advies")).toBeTruthy();
		expect(screen.getByText("Gepost door T3")).toBeTruthy();
	});

	it("retains the delegate mark and reason after rule deletion without offering a pick", () => {
		const result = answered(0);
		render(
			<ItemCard
				app={stubApp(vi.fn())}
				result={{
					...result,
					answer: {
						choice: "Helm",
						choiceIndex: 0,
						via: "delegate",
						at: NOW,
						actions: [],
						delegate: { clientId: "client_2", name: "Agent B" },
						comment: "Korter.",
					},
				}}
			/>,
		);
		expect(screen.getByText("namens jou")).toBeTruthy();
		expect(screen.getByText("Agent B koos Helm")).toBeTruthy();
		expect(screen.getByText(/regel verwijderd/)).toBeTruthy();
		expect(screen.getByText("Reden: Korter.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /Kies/ })).toBeNull();
	});

	it("holds a pick for five seconds, then answers once and tells the model", async () => {
		const call = vi.fn().mockResolvedValue(ok(answered(1)));
		const app = stubApp(call);
		render(<ItemCard app={app} result={card} />);
		fireEvent.change(screen.getByRole("textbox"), {
			target: { value: " na de demo " },
		});
		fireEvent.click(screen.getByRole("button", { name: "Kies: Rudder" }));
		expect(screen.getByText("Versturen over 5s")).toBeTruthy();
		expect(call).not.toHaveBeenCalled();
		await waitOut();
		expect(call).toHaveBeenCalledTimes(1);
		expect(call).toHaveBeenCalledWith({
			name: "answer_item",
			arguments: {
				itemId: "item_1",
				choiceIndex: 1,
				itemVersion: 1000,
				comment: "na de demo",
			},
		});
		expect(screen.getByText("Verstuurd: opmerking op het issue")).toBeTruthy();
		expect(app.updateModelContext).toHaveBeenCalledWith({
			content: [
				{
					type: "text",
					text: "Eric beantwoordde APP-12: Rudder. Notitie: na de demo",
				},
			],
		});
	});

	it("sends nothing when undone", async () => {
		const call = vi.fn();
		render(<ItemCard app={stubApp(call)} result={card} />);
		fireEvent.click(screen.getByRole("button", { name: "Kies: Helm" }));
		fireEvent.click(screen.getByRole("button", { name: "Ongedaan maken" }));
		await waitOut();
		expect(call).not.toHaveBeenCalled();
		expect(screen.getByRole("button", { name: "Kies: Helm" })).toBeTruthy();
	});

	it("keeps the choice and note after a failure, and sends them again", async () => {
		const call = vi
			.fn()
			.mockResolvedValueOnce(refused())
			.mockResolvedValue(ok(answered(0)));
		render(<ItemCard app={stubApp(call)} result={card} />);
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "ok" } });
		fireEvent.click(screen.getByRole("button", { name: "Kies: Helm" }));
		await waitOut();
		expect(screen.getByRole("alert").textContent).toContain("Niet verstuurd.");
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Opnieuw" }));
		});
		expect(call).toHaveBeenCalledTimes(2);
		expect(call.mock.calls[1]?.[0]).toEqual(call.mock.calls[0]?.[0]);
		expect(call.mock.calls[1]?.[0].arguments).toMatchObject({
			choiceIndex: 0,
			comment: "ok",
		});
	});

	it("ignores a second pick while holding, and sends once", async () => {
		const call = vi.fn().mockResolvedValue(ok(answered(0)));
		render(<ItemCard app={stubApp(call)} result={card} />);
		fireEvent.click(screen.getByRole("button", { name: "Kies: Helm" }));
		fireEvent.click(screen.getByRole("button", { name: "Kies: Rudder" }));
		await waitOut();
		expect(call).toHaveBeenCalledTimes(1);
		expect(call.mock.calls[0]?.[0].arguments.choiceIndex).toBe(0);
	});

	it("shows its own answer as sent when a retry finds it already stored", async () => {
		const call = vi
			.fn()
			.mockResolvedValueOnce(refused())
			.mockResolvedValueOnce(refused("itemClosed"))
			.mockResolvedValue(ok(answered(0)));
		const app = stubApp(call);
		render(<ItemCard app={app} result={card} />);
		fireEvent.click(screen.getByRole("button", { name: "Kies: Helm" }));
		await waitOut();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Opnieuw" }));
		});
		expect(screen.getByText("Verstuurd: opmerking op het issue")).toBeTruthy();
		expect(app.updateModelContext).toHaveBeenCalledWith({
			content: [{ type: "text", text: "Eric beantwoordde APP-12: Helm." }],
		});
	});

	it("reloads the card when the item changed under it", async () => {
		const call = vi
			.fn()
			.mockResolvedValueOnce(refused("itemChanged"))
			.mockResolvedValue(ok(card));
		render(<ItemCard app={stubApp(call)} result={card} />);
		fireEvent.click(screen.getByRole("button", { name: "Kies: Helm" }));
		await waitOut();
		expect(
			screen.getByText("Dit item is veranderd. Bekijk het opnieuw en kies."),
		).toBeTruthy();
		expect(call).toHaveBeenLastCalledWith({
			name: "show_item",
			arguments: { itemId: "item_1" },
		});
	});

	it("is read-only without write access", () => {
		const call = vi.fn();
		render(
			<ItemCard app={stubApp(call)} result={{ ...card, canWrite: false }} />,
		);
		expect(screen.queryByRole("button", { name: /Kies/ })).toBeNull();
		expect(screen.queryByRole("textbox")).toBeNull();
		expect(
			screen.getByText(
				"Deze verbinding mag alleen lezen. Beantwoord dit in Helm.",
			),
		).toBeTruthy();
	});

	it("sends merge, release, design and datamodel items to Helm", () => {
		const app = stubApp(vi.fn());
		render(
			<ItemCard
				app={app}
				result={{
					...card,
					locale: "en",
					item: {
						...card.item,
						kind: "merge",
						section: "merge",
						appOnly: true,
					},
				}}
			/>,
		);
		expect(screen.queryByRole("button", { name: /Pick/ })).toBeNull();
		expect(
			screen.getByText(
				"Merging needs Face ID or a fresh sign-in, so you answer this one in Helm.",
			),
		).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Open in Helm ↗" }));
		expect(app.openLink).toHaveBeenCalledWith({
			url: "https://helm.example/i/item_1",
		});
	});

	it("opens a T3 thread ref through the host, and drops other schemes (APP-1087)", () => {
		const app = stubApp(vi.fn());
		const thread = "t3-thread://v2/env/thread:project:a:b";
		render(
			<ItemCard
				app={app}
				result={{
					...card,
					item: {
						...card.item,
						refs: [
							{ kind: "thread", provider: "t3", externalId: "b", url: thread },
							{
								kind: "issue",
								provider: "t3",
								externalId: "APP-1",
								url: thread,
							},
						],
					},
				}}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "thread · b" }));
		expect(app.openLink).toHaveBeenCalledWith({ url: thread });
		app.openLink.mockClear();
		fireEvent.click(screen.getByRole("button", { name: "issue · APP-1" }));
		expect(app.openLink).not.toHaveBeenCalled();
	});

	it("says when the item was answered elsewhere or withdrawn", () => {
		render(<ItemCard app={stubApp(vi.fn())} result={answered(0)} />);
		expect(screen.getByRole("status").textContent).toMatch(
			/^Al beantwoord in Helm om .+ \(Helm\)\.$/,
		);
		cleanup();
		render(
			<ItemCard
				app={stubApp(vi.fn())}
				result={{ ...card, item: { ...card.item, status: "withdrawn" } }}
			/>,
		);
		expect(screen.getByRole("status").textContent).toBe(
			"De agent heeft deze vraag ingetrokken.",
		);
	});
});

const inbox: InboxResult = {
	view: "inbox",
	locale: "en",
	helmUrl: "https://helm.example",
	canWrite: true,
	now: NOW,
	open: 5,
	blocking: 1,
	oldest: NOW - 50 * 3600_000,
	sections: [
		{
			key: "choice",
			open: 4,
			blocking: 1,
			unsure: 0,
			items: [
				{
					id: "item_1",
					issues: { first: "APP-12", more: 0 },
					title: "Welke naam?",
					app: "Helm",
					waitingSince: NOW - 50 * 3600_000,
					blocksWork: true,
				},
			],
		},
		{ key: "triaged", open: 1, blocking: 0, unsure: 1, items: [] },
	],
};

describe("Inbox view", () => {
	it("opens an item's card from a section and goes back", async () => {
		const call = vi
			.fn()
			.mockResolvedValueOnce(ok(card))
			.mockResolvedValue(ok(inbox));
		render(<Inbox app={stubApp(call)} result={inbox} />);
		expect(screen.getByText("5 waiting on you")).toBeTruthy();
		expect(screen.getByText("oldest 2d · 1 blocking work")).toBeTruthy();
		expect(screen.getByText("1 unsure")).toBeTruthy();
		const section = screen.getByRole("button", { name: /Decisions/ });
		fireEvent.click(section);
		expect(section.getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByText("+ 3 more")).toBeTruthy();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: /Welke naam\?/ }));
		});
		expect(call).toHaveBeenCalledWith({
			name: "show_item",
			arguments: { itemId: "item_1" },
		});
		expect(screen.getByRole("heading", { name: "Welke naam?" })).toBeTruthy();
		await act(async () => {
			fireEvent.click(
				screen.getByRole("button", { name: "← Inbox · Decisions" }),
			);
		});
		expect(screen.getByText("5 waiting on you")).toBeTruthy();
	});

	it("counts again after coming back from a card", async () => {
		const call = vi
			.fn()
			.mockResolvedValueOnce(ok(card))
			.mockResolvedValue(ok({ ...inbox, open: 4, blocking: 0, sections: [] }));
		render(<Inbox app={stubApp(call)} result={inbox} />);
		fireEvent.click(screen.getByRole("button", { name: /Decisions/ }));
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: /Welke naam\?/ }));
		});
		await act(async () => {
			fireEvent.click(
				screen.getByRole("button", { name: "← Inbox · Decisions" }),
			);
		});
		expect(call).toHaveBeenLastCalledWith({
			name: "show_inbox",
			arguments: {},
		});
		expect(screen.getByText("4 waiting on you")).toBeTruthy();
	});

	it("shows a newer inbox the host delivers", () => {
		const { rerender } = render(
			<Inbox app={stubApp(vi.fn())} result={inbox} />,
		);
		rerender(<Inbox app={stubApp(vi.fn())} result={{ ...inbox, open: 2 }} />);
		expect(screen.getByText("2 waiting on you")).toBeTruthy();
	});

	it("says when nothing is waiting", () => {
		render(
			<Inbox
				app={stubApp(vi.fn())}
				result={{ ...inbox, locale: "nl", open: 0, blocking: 0, sections: [] }}
			/>,
		);
		expect(screen.getByText("Niets wacht op jou.")).toBeTruthy();
	});
});
