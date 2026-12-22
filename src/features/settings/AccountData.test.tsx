import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { type Session, SessionProvider, stubSession } from "../../lib/session";
import { AccountData } from "./AccountData";

const NOW = Date.UTC(2026, 11, 21, 12);

afterEach(() => vi.restoreAllMocks());

function renderData(session: Session) {
	const api = createFakeHelm(demoState(NOW), { latencyMs: 0, now: () => NOW });
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={session}>
				<HelmDataProvider api={api}>
					<AccountData />
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
	return api;
}

async function confirmDelete() {
	fireEvent.click(
		screen.getByRole("button", { name: "Verwijder je Helm-gegevens" }),
	);
	fireEvent.click(
		await screen.findByRole("button", {
			name: "Verwijder alles",
			hidden: true,
		}),
	);
}

it("deletes after a fresh sign-in for this account, then signs out", async () => {
	const signOut = vi.fn();
	const confirmIdentity = vi.fn(async () => true);
	const api = renderData(stubSession({ signOut, confirmIdentity }));
	const deleteData = vi.spyOn(api, "deleteData");
	await confirmDelete();
	await vi.waitFor(() => expect(signOut).toHaveBeenCalled());
	expect(confirmIdentity).toHaveBeenCalled();
	expect(deleteData).toHaveBeenCalledWith({
		expectedSubject: "user_eric",
		sessionToken: "stub-session-token",
	});
});

it("deletes nothing when the sign-in is cancelled", async () => {
	const signOut = vi.fn();
	const api = renderData(
		stubSession({ signOut, confirmIdentity: async () => false }),
	);
	const deleteData = vi.spyOn(api, "deleteData");
	await confirmDelete();
	await vi.waitFor(() =>
		expect(
			screen.queryByRole("button", { name: "Verwijder alles" }),
		).toBeNull(),
	);
	expect(deleteData).not.toHaveBeenCalled();
	expect(signOut).not.toHaveBeenCalled();
});

it("says so when the server wants a newer sign-in", async () => {
	const signOut = vi.fn();
	const api = renderData(stubSession({ signOut }));
	vi.spyOn(api, "deleteData").mockRejectedValue(
		Object.assign(new Error("x"), { data: { code: "recentSignInRequired" } }),
	);
	await confirmDelete();
	expect(
		await screen.findByText(/inlog van de laatste 5 minuten/),
	).toBeTruthy();
	expect(signOut).not.toHaveBeenCalled();
});

it("confirms again and continues when the cached sign-in was stale", async () => {
	const signOut = vi.fn();
	const confirmIdentity = vi.fn(async () => true);
	const api = renderData(
		stubSession({ signOut, confirmIdentity, recentSignInAt: () => Date.now() }),
	);
	vi.spyOn(api, "deleteData")
		.mockRejectedValueOnce(
			Object.assign(new Error("x"), { data: { code: "recentSignInRequired" } }),
		)
		.mockResolvedValue({ done: true });
	await confirmDelete();
	await vi.waitFor(() => expect(signOut).toHaveBeenCalled());
	expect(confirmIdentity).toHaveBeenCalledTimes(1);
});

it("says some data may be gone when the first call fails", async () => {
	const api = renderData(stubSession());
	vi.spyOn(api, "deleteData").mockRejectedValue(new Error("offline"));
	await confirmDelete();
	// A lost response can still have deleted rows: never promise nothing was.
	expect(
		await screen.findByText(/kunnen al deels of helemaal weg zijn/),
	).toBeTruthy();
});

it("keeps the partial warning when another account signs in halfway", async () => {
	const api = renderData(stubSession());
	vi.spyOn(api, "deleteData")
		.mockResolvedValueOnce({ done: false })
		.mockRejectedValueOnce(
			Object.assign(new Error("x"), { data: { code: "accountChanged" } }),
		);
	await confirmDelete();
	const alert = await screen.findByRole("alert");
	expect(alert.textContent).toMatch(/Een deel van je Helm-gegevens/);
	expect(alert.textContent).toMatch(/ander account/);
});

it("says part is already deleted when a later batch fails", async () => {
	const signOut = vi.fn();
	const api = renderData(stubSession({ signOut }));
	vi.spyOn(api, "deleteData")
		.mockResolvedValueOnce({ done: false })
		.mockRejectedValueOnce(new Error("offline"));
	await confirmDelete();
	expect(
		await screen.findByText(/Een deel van je Helm-gegevens is al verwijderd/),
	).toBeTruthy();
	expect(signOut).not.toHaveBeenCalled();
});

it("downloads the export as a JSON file", async () => {
	const createObjectURL = vi.fn(() => "blob:helm");
	vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL: vi.fn() });
	const click = vi
		.spyOn(HTMLAnchorElement.prototype, "click")
		.mockImplementation(() => undefined);
	renderData(stubSession());
	fireEvent.click(screen.getByRole("button", { name: "Download je gegevens" }));
	await vi.waitFor(() => expect(click).toHaveBeenCalled());
	expect(createObjectURL).toHaveBeenCalled();
	vi.unstubAllGlobals();
});
