import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import type { HelmApi } from "../../lib/helm/api";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState, type HelmState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider, useAnswerQueue } from "../answering/answer-queue";
import { ConnectionsTab } from "./Connections";

const NOW = Date.UTC(2026, 11, 8, 12);

/** The toast as the Toaster shows it, without the router it needs. */
function Notice() {
	const { notice } = useAnswerQueue();
	if (!notice) return null;
	return (
		<div role="status">
			{notice.message}
			{notice.body ? ` ${notice.body}` : null}
			{notice.action ? (
				<button type="button" onClick={notice.action.run}>
					{notice.action.label}
				</button>
			) : null}
		</div>
	);
}

function Tab({ api }: { api: HelmApi }) {
	// Settings unmounts a tab when another one is chosen.
	const [open, setOpen] = useState(true);
	return (
		<HelmDataProvider api={api}>
			<AnswerQueueProvider>
				<button type="button" onClick={() => setOpen(!open)}>
					tab
				</button>
				{open ? <Snapshot api={api} /> : null}
				<Notice />
			</AnswerQueueProvider>
		</HelmDataProvider>
	);
}

function Snapshot({ api }: { api: HelmApi }) {
	const snapshot = api.getSnapshot();
	return snapshot ? <ConnectionsTab snapshot={snapshot} /> : null;
}

/** Only callbacks (other kinds link into the router): OpenBot marked, T3 not, Oud revoked. */
function state(): HelmState {
	const seed = demoState(NOW);
	const openBot = seed.connections.find((c) => c.id === "c-openbot");
	if (!openBot) throw new Error("seed has no OpenBot callback");
	return {
		...seed,
		items: [],
		connections: [
			openBot,
			{ ...openBot, id: "c-t3", account: "T3", t3Start: false },
			{
				...openBot,
				id: "c-old",
				account: "Oud",
				status: "revoked",
				revokedAt: NOW - 86_400_000,
				t3Start: false,
			},
		],
	};
}

function renderTab(seed = state()) {
	const api = createFakeHelm(seed, { latencyMs: 0, now: () => NOW });
	const view = render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<Tab api={api} />
			</SessionProvider>
		</LocaleProvider>,
	);
	api.subscribe(() =>
		view.rerender(
			<LocaleProvider config={i18nConfig} initialLocale="nl">
				<SessionProvider value={stubSession()}>
					<Tab api={api} />
				</SessionProvider>
			</LocaleProvider>,
		),
	);
	return api;
}

const marked = (api: HelmApi) =>
	api
		.getSnapshot()
		?.connections.filter((c) => c.t3Start)
		.map((c) => c.account);

it("shows the T3 start on its callback, and a greyed switch on a revoked one", () => {
	renderTab();
	const openBot = screen.getByRole("switch", {
		name: "T3-start voor Webhook · OpenBot",
	});
	expect(openBot.getAttribute("aria-checked")).toBe("true");
	expect(screen.getByText("Voorbereiden in T3 stuurt hierheen")).toBeTruthy();
	const old = screen.getByRole("switch", {
		name: "T3-start voor Webhook · Oud",
	}) as HTMLButtonElement;
	expect(old.disabled).toBe(true);
	expect(
		screen.getByText(/ingetrokken op .*, kan geen T3-start zijn/),
	).toBeTruthy();
	expect(screen.queryByText(/Zet T3-start aan bij de webhook/)).toBeNull();
});

it("moves the mark in one step, with an undo that puts it back", async () => {
	const api = renderTab();
	await act(async () => {
		fireEvent.click(
			screen.getByRole("switch", { name: "T3-start voor Webhook · T3" }),
		);
	});
	expect(marked(api)).toEqual(["T3"]);
	expect(screen.getByRole("status").textContent).toContain(
		"T3-start is nu Webhook · T3 Webhook · OpenBot krijgt geen startverzoeken meer.",
	);
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Ongedaan maken" }));
	});
	expect(marked(api)).toEqual(["OpenBot"]);
});

it("turns it off without asking, shows the footer and leaves the card without T3", async () => {
	const api = renderTab();
	await act(async () => {
		fireEvent.click(
			screen.getByRole("switch", { name: "T3-start voor Webhook · OpenBot" }),
		);
	});
	expect(marked(api)).toEqual([]);
	expect(api.getSnapshot()?.t3Connected).toBe(false);
	expect(screen.getByRole("status").textContent).toContain(
		"Geen T3-start meer",
	);
	expect(screen.getByText(/Zet T3-start aan bij de webhook/)).toBeTruthy();
});

it("says so when saving fails, without undo", async () => {
	const api = renderTab();
	api.setOffline(true);
	await act(async () => {
		fireEvent.click(
			screen.getByRole("switch", { name: "T3-start voor Webhook · T3" }),
		);
	});
	expect(screen.getByRole("status").textContent).toContain(
		"T3-start opslaan lukte niet.",
	);
	expect(screen.queryByRole("button", { name: "Ongedaan maken" })).toBeNull();
	expect(marked(api)).toEqual(["OpenBot"]);
});

it("shows the empty state with + Webhook when there is no callback", () => {
	renderTab({ ...state(), connections: [] });
	expect(screen.getByText("Nog geen webhook")).toBeTruthy();
	expect(screen.getByRole("button", { name: "+ Webhook" })).toBeTruthy();
});

it("undoes to the callback the last save replaced when switches follow quickly", async () => {
	// OpenBot marked; T3 and then Derde are turned on before the list shows
	// T3's save. The toast names T3, and its undo goes back to T3, not to
	// OpenBot (APP-1209 review).
	const seed = state();
	const derde = { ...seed.connections[1], id: "c-derde", account: "Derde" };
	const fake = createFakeHelm(
		{ ...seed, connections: [...seed.connections, derde] },
		{ latencyMs: 0, now: () => NOW },
	);
	let release = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const api: HelmApi = {
		...fake,
		setT3Start: async (id, on) => {
			await gate;
			return fake.setT3Start(id, on);
		},
	};
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<Tab api={api} />
			</SessionProvider>
		</LocaleProvider>,
	);
	fireEvent.click(
		screen.getByRole("switch", { name: "T3-start voor Webhook · T3" }),
	);
	fireEvent.click(
		screen.getByRole("switch", { name: "T3-start voor Webhook · Derde" }),
	);
	await act(async () => release());
	expect(marked(fake)).toEqual(["Derde"]);
	expect(screen.getByRole("status").textContent).toContain(
		"T3-start is nu Webhook · Derde Webhook · T3 krijgt geen startverzoeken meer.",
	);
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Ongedaan maken" }));
	});
	expect(marked(fake)).toEqual(["T3"]);
});

it("drops the off notice and its undo when another callback is turned on", async () => {
	// OpenBot off, then T3 on within the undo window: T3 replaces nothing,
	// so no new toast, but the stale undo must not move the mark back.
	const api = renderTab();
	await act(async () => {
		fireEvent.click(
			screen.getByRole("switch", { name: "T3-start voor Webhook · OpenBot" }),
		);
	});
	expect(screen.getByRole("status").textContent).toContain(
		"Geen T3-start meer",
	);
	await act(async () => {
		fireEvent.click(
			screen.getByRole("switch", { name: "T3-start voor Webhook · T3" }),
		);
	});
	expect(marked(api)).toEqual(["T3"]);
	expect(screen.queryByRole("status")).toBeNull();
	expect(screen.queryByRole("button", { name: "Ongedaan maken" })).toBeNull();
});

const t3Switch = (account: string) =>
	screen.getByRole("switch", { name: `T3-start voor Webhook · ${account}` });

it("drops the off notice also when the tab was left and opened again", async () => {
	const api = renderTab();
	await act(async () => {
		fireEvent.click(t3Switch("OpenBot"));
	});
	fireEvent.click(screen.getByRole("button", { name: "tab" }));
	fireEvent.click(screen.getByRole("button", { name: "tab" }));
	// Still the last change, so its undo is still offered.
	expect(screen.getByRole("button", { name: "Ongedaan maken" })).toBeTruthy();
	await act(async () => {
		fireEvent.click(t3Switch("T3"));
	});
	expect(marked(api)).toEqual(["T3"]);
	expect(screen.queryByRole("status")).toBeNull();
});

it("an undo does nothing, without an error, after a change made elsewhere", async () => {
	const api = renderTab();
	await act(async () => {
		fireEvent.click(t3Switch("OpenBot"));
	});
	// Another device turns T3 on; this tab never saw that save.
	await act(async () => {
		await api.setT3Start("c-t3", true);
	});
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Ongedaan maken" }));
	});
	expect(marked(api)).toEqual(["T3"]);
	expect(screen.queryByText(/T3-start opslaan lukte niet/)).toBeNull();
});

it("an undo does nothing once the mark moved away and came back elsewhere", async () => {
	const api = renderTab();
	await act(async () => {
		fireEvent.click(t3Switch("T3"));
	});
	await act(async () => {
		await api.setT3Start("c-t3", false);
		await api.setT3Start("c-t3", true);
	});
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Ongedaan maken" }));
	});
	expect(marked(api)).toEqual(["T3"]);
});

it("shows a saving switch halfway, busy and deaf to taps, and leaves the others usable", async () => {
	const fake = createFakeHelm(state(), { latencyMs: 0, now: () => NOW });
	const saves: string[] = [];
	let release = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const api: HelmApi = {
		...fake,
		setT3Start: async (id, on) => {
			saves.push(id);
			await gate;
			return fake.setT3Start(id, on);
		},
	};
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<Tab api={api} />
			</SessionProvider>
		</LocaleProvider>,
	);
	fireEvent.click(t3Switch("T3"));
	const saving = t3Switch("T3");
	// The saved state, busy and unavailable: nothing is claimed early.
	expect(saving.getAttribute("aria-checked")).toBe("false");
	expect(saving.getAttribute("aria-busy")).toBe("true");
	expect(saving.getAttribute("aria-disabled")).toBe("true");
	expect(saving.firstElementChild?.className).toContain("translate-x-[10px]");
	fireEvent.click(saving);
	expect(saves).toEqual(["c-t3"]);
	expect(t3Switch("OpenBot").getAttribute("aria-busy")).toBeNull();
	fireEvent.click(t3Switch("OpenBot"));
	expect(saves).toEqual(["c-t3", "c-openbot"]);
	await act(async () => release());
	expect(t3Switch("T3").getAttribute("aria-busy")).toBeNull();
});
