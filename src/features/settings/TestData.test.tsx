import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider } from "../answering/answer-queue";
import { Toaster } from "../answering/toaster";
import { TestData } from "./TestData";

const NOW = Date.UTC(2027, 0, 2, 12);

afterEach(() => vi.restoreAllMocks());

function renderSection(testData: boolean) {
	const api = createFakeHelm(demoState(NOW), {
		latencyMs: 0,
		now: () => NOW,
		testData,
	});
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						<TestData />
						<Toaster />
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
	return api;
}

async function confirm(row: string, button: string) {
	fireEvent.click(screen.getByRole("button", { name: row }));
	fireEvent.click(
		await screen.findByRole("button", { name: button, hidden: true }),
	);
}

it("shows nothing to an account off the list", () => {
	renderSection(false);
	expect(screen.queryByText("Testdata")).toBeNull();
	expect(screen.queryByRole("button", { name: "Testdata laden" })).toBeNull();
});

it("loads after the confirmation and says so", async () => {
	const api = renderSection(true);
	const load = vi.spyOn(api, "loadTestData");
	await confirm("Testdata laden", "Laden");
	await screen.findByText("Testdata geladen");
	expect(load).toHaveBeenCalledOnce();
});

it("clears after the confirmation and says so", async () => {
	const api = renderSection(true);
	const clear = vi.spyOn(api, "clearTestData");
	await confirm("Testdata wissen", "Wissen");
	await screen.findByText("Testdata gewist");
	expect(clear).toHaveBeenCalledOnce();
});

it("does nothing when the confirmation is cancelled", async () => {
	const api = renderSection(true);
	const clear = vi.spyOn(api, "clearTestData");
	await confirm("Testdata wissen", "Annuleren");
	expect(clear).not.toHaveBeenCalled();
});

it("shows the error when loading fails", async () => {
	const api = renderSection(true);
	api.setOffline(true);
	await confirm("Testdata laden", "Laden");
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Dat lukte niet. Probeer het opnieuw.",
	);
});
