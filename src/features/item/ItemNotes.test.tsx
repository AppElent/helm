import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { NoteHistory, SendNoteOnly } from "./ItemNotes";

const NOW = Date.UTC(2026, 11, 24, 12);
const state = demoState(NOW);
const item = state.items.find((i) => i.status === "open");
if (!item) throw new Error("seed has no open item");

function Field({ itemId }: { itemId: string }) {
	const [text, setText] = useState("");
	return (
		<>
			<textarea
				aria-label="note"
				value={text}
				onChange={(event) => setText(event.target.value)}
			/>
			<SendNoteOnly itemId={itemId} text={text} onSent={() => setText("")} />
			<NoteHistory itemId={itemId} />
		</>
	);
}

const view = (api = createFakeHelm(state, { latencyMs: 0, now: () => NOW })) =>
	render(
		<HelmDataProvider api={api}>
			<LocaleProvider config={i18nConfig} initialLocale="nl">
				<Field itemId={item.id} />
			</LocaleProvider>
		</HelmDataProvider>,
	);

it("sends a note without an answer and shows it waiting, twice in order (APP-1833)", async () => {
	const api = createFakeHelm(state, { latencyMs: 0, now: () => NOW });
	view(api);
	const send = screen.getByRole("button", { name: "Alleen notitie sturen" });
	expect((send as HTMLButtonElement).disabled).toBe(true);
	expect(screen.queryByRole("region", { name: "Notities" })).toBeNull();

	const field = screen.getByLabelText("note") as HTMLTextAreaElement;
	fireEvent.change(field, { target: { value: "Dit wil ik niet zo" } });
	await act(async () => {
		fireEvent.click(send);
	});
	expect(field.value).toBe("");
	expect(screen.getByRole("status").textContent).toBe("Notitie verstuurd");
	fireEvent.change(field, { target: { value: "En waarom niet X?" } });
	await act(async () => {
		fireEvent.click(send);
	});

	const history = screen.getByRole("region", { name: "Notities" });
	const rows = history.querySelectorAll("li");
	expect([...rows].map((row) => row.querySelector("p")?.textContent)).toEqual([
		"Dit wil ik niet zo",
		"En waarom niet X?",
	]);
	expect(history.textContent).toContain("Wacht op agent");
	// The item itself is still open and unanswered.
	const after = api.getSnapshot()?.allItems.find((i) => i.id === item.id);
	expect(after?.status).toBe("open");
});

it("keeps the text and says why when sending fails", async () => {
	const api = createFakeHelm(state, { latencyMs: 0, now: () => NOW });
	api.setOffline(true);
	view(api);
	const field = screen.getByLabelText("note") as HTMLTextAreaElement;
	fireEvent.change(field, { target: { value: "Vraag" } });
	await act(async () => {
		fireEvent.click(
			screen.getByRole("button", { name: "Alleen notitie sturen" }),
		);
	});
	expect(field.value).toBe("Vraag");
	expect(screen.getByRole("alert").textContent).toBe("Notitie niet verstuurd");
});

it("shows the agent's reply under a handled note", () => {
	const api = createFakeHelm(
		{
			...state,
			notes: [
				{
					id: "n1",
					itemId: item.id,
					text: "Let ook op X",
					at: NOW - 60_000,
					waiting: false,
					fetchedAt: NOW - 30_000,
					ack: { result: "X toegevoegd aan de details", at: NOW },
				},
			],
		},
		{ latencyMs: 0 },
	);
	view(api);
	const history = screen.getByRole("region", { name: "Notities" });
	expect(history.textContent).toContain("Afgehandeld door agent");
	expect(history.textContent).toContain("Agent: X toegevoegd aan de details");
});
