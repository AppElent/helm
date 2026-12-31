import { act, fireEvent, render, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { expect, it, vi } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState, type HelmState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider } from "../answering/answer-queue";
import { Toaster } from "../answering/toaster";
import { ConnectionsTab } from "./Connections";

const NOW = Date.UTC(2026, 11, 8, 12);

function renderTab(connections: HelmState["connections"]) {
	const api = createFakeHelm(
		{ ...demoState(NOW), items: [], connections },
		{ latencyMs: 0, now: () => NOW },
	);
	const tree = () => {
		const snapshot = api.getSnapshot();
		if (!snapshot) throw new Error("the fake has no snapshot");
		return (
			<LocaleProvider config={i18nConfig} initialLocale="nl">
				<SessionProvider value={stubSession()}>
					<HelmDataProvider api={api}>
						<AnswerQueueProvider>
							<ConnectionsTab snapshot={snapshot} />
							<Toaster />
						</AnswerQueueProvider>
					</HelmDataProvider>
				</SessionProvider>
			</LocaleProvider>
		);
	};
	const { rerender } = render(tree());
	/** The route passes the latest snapshot down; this does the same. */
	return Object.assign(api, { refresh: () => rerender(tree()) });
}

/** Only callbacks: other kinds link into the router. */
function openBot() {
	const callback = demoState(NOW).connections.find((c) => c.id === "c-openbot");
	if (!callback) throw new Error("seed has no OpenBot callback");
	return { ...callback, cleanup: undefined };
}

it("shows a callback with its secret and last delivery, without a switch", () => {
	renderTab([openBot()]);
	expect(screen.getByText("OpenBot")).toBeTruthy();
	expect(screen.getByText(/a91f.*laatste/)).toBeTruthy();
	// The one switch is the account's T3 setting, not the callback's.
	expect(screen.getAllByRole("switch")).toHaveLength(1);
	expect(screen.queryByText(/T3-start/)).toBeNull();
});

it("switches the factory workflow for Open in T3 (APP-1960)", async () => {
	// The demo account runs the factory.
	const api = renderTab([]);
	const toggle = screen.getByRole("switch", { name: "Factory-werkwijze" });
	expect(toggle.getAttribute("aria-checked")).toBe("true");
	await act(async () => {
		fireEvent.click(toggle);
	});
	expect(api.getSnapshot()?.settings.t3Factory).toBe(false);
	api.refresh();
	expect(
		screen
			.getByRole("switch", { name: "Factory-werkwijze" })
			.getAttribute("aria-checked"),
	).toBe("false");
});

it("ignores taps while the T3 setting saves, and keeps the saved value on failure", async () => {
	const api = renderTab([]);
	let fail: (error: Error) => void = () => {};
	const save = vi
		.spyOn(api, "setT3Factory")
		.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
	const toggle = screen.getByRole("switch", { name: "Factory-werkwijze" });
	await act(async () => {
		fireEvent.click(toggle);
	});
	expect(toggle.getAttribute("aria-busy")).toBe("true");
	await act(async () => {
		fireEvent.click(toggle);
	});
	expect(save).toHaveBeenCalledTimes(1);
	await act(async () => fail(new Error("offline")));
	expect(toggle.getAttribute("aria-busy")).toBeNull();
	expect(toggle.getAttribute("aria-checked")).toBe("true");
});

it("says when a callback was revoked, and offers to reconnect", () => {
	renderTab([{ ...openBot(), status: "revoked", revokedAt: NOW - 86_400_000 }]);
	expect(screen.getByText(/toegang ingetrokken op/)).toBeTruthy();
	expect(
		screen.getByRole("button", { name: "Opnieuw verbinden" }),
	).toBeTruthy();
});

it("shows the usual empty line when there is no callback", () => {
	renderTab([]);
	// One per kind: issues, code, errors and callbacks.
	expect(screen.getAllByText("Nog niets verbonden.")).toHaveLength(4);
});

it("allows and stops an agent cleaning up on a callback (APP-2173)", async () => {
	const api = renderTab([
		{
			...openBot(),
			cleanup: [
				{
					clientId: "client_op",
					name: "Operator",
					label: "Operator",
					on: false,
				},
				{ clientId: "client_t3", name: "T3", label: "T3", on: true },
			],
		},
	]);
	expect(screen.getByText("Mag opruimen")).toBeTruthy();
	const operator = screen.getByRole("switch", {
		name: "Operator mag opruimen bij OpenBot",
	});
	expect(operator.getAttribute("aria-checked")).toBe("false");
	expect(
		screen
			.getByRole("switch", { name: "T3 mag opruimen bij OpenBot" })
			.getAttribute("aria-checked"),
	).toBe("true");
	const save = vi.spyOn(api, "setCleanupAgent");
	await act(async () => {
		fireEvent.click(operator);
	});
	expect(save).toHaveBeenCalledWith({
		connectionId: "c-openbot",
		clientId: "client_op",
		on: true,
	});
	api.refresh();
	expect(
		screen
			.getByRole("switch", { name: "Operator mag opruimen bij OpenBot" })
			.getAttribute("aria-checked"),
	).toBe("true");
});

it("ignores taps while a cleanup switch saves, and says why a save failed", async () => {
	const api = renderTab([
		{
			...openBot(),
			cleanup: [
				{
					clientId: "client_op",
					name: "Operator",
					label: "Operator",
					on: false,
				},
			],
		},
	]);
	let fail: (error: unknown) => void = () => {};
	const save = vi
		.spyOn(api, "setCleanupAgent")
		.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
	const toggle = screen.getByRole("switch", {
		name: "Operator mag opruimen bij OpenBot",
	});
	await act(async () => {
		fireEvent.click(toggle);
	});
	expect(toggle.getAttribute("aria-busy")).toBe("true");
	await act(async () => {
		fireEvent.click(toggle);
	});
	expect(save).toHaveBeenCalledTimes(1);
	await act(async () => fail(new ConvexError({ code: "cleanupAgentsLimit" })));
	expect(toggle.getAttribute("aria-busy")).toBeNull();
	expect(toggle.getAttribute("aria-checked")).toBe("false");
	expect(
		await screen.findByText(
			"Hoogstens 20 agents mogen opruimen op één callback. Zet er eerst een uit.",
		),
	).toBeTruthy();
});

it("has no cleanup switches on a revoked callback", () => {
	renderTab([
		{
			...openBot(),
			status: "revoked",
			revokedAt: NOW - 86_400_000,
			cleanup: undefined,
		},
	]);
	expect(screen.queryByText("Mag opruimen")).toBeNull();
});
