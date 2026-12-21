import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import type { HelmApi } from "../../lib/helm/api";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoSetup, demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SetupCard } from "./SetupCard";
import { SetupSecrets } from "./SetupSecrets";

const NOW = Date.UTC(2026, 11, 8, 12);

function inApp(children: React.ReactNode, api?: HelmApi) {
	const helm =
		api ??
		createFakeHelm(demoState(NOW), {
			latencyMs: 0,
			deliveryMs: 0,
			now: () => NOW,
		});
	return render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<HelmDataProvider api={helm}>{children}</HelmDataProvider>
		</LocaleProvider>,
	);
}

it("shows the change grouped, with marks in words and one sentence per row", () => {
	inApp(<SetupCard proposal={demoSetup()} />);
	expect(screen.getByText("Verbindingen")).toBeTruthy();
	expect(screen.getByText("https://t3.example.com/hooks/helm")).toBeTruthy();
	expect(
		screen.getByText(
			"Geheim maakt Helm bij goedkeuren. De agent ziet het nooit.",
		),
	).toBeTruthy();
	expect(
		screen.getByText(
			"Gewijzigd: route Keuzes voor sectie Keuzes, Issue-opmerking: “[Helm] {naam}: {keuze}. {notitie}”, Callback T3 factory.",
		),
	).toBeTruthy();
	// Which items each route takes, so a match-only change shows (APP-1176).
	expect(screen.getByText("Voor sectie Testen")).toBeTruthy();
});

it("shows a route whose match changed, with what it took before", () => {
	const proposal = demoSetup();
	const [, changed] = proposal.change.routes;
	if (changed?.op !== "change") throw new Error("fixture has no change op");
	inApp(
		<SetupCard
			proposal={{
				...proposal,
				change: {
					...proposal.change,
					routes: [{ op: "change", routeId: changed.routeId, match: {} }],
				},
			}}
		/>,
	);
	expect(screen.getByText("Voor elk item")).toBeTruthy();
	expect(screen.getByText(/was: sectie Keuzes/)).toBeTruthy();
});

it("says what changed when the proposal is stale", () => {
	inApp(
		<SetupCard
			proposal={{
				...demoSetup(),
				stale: { reason: "connectionChanged", name: "Linear" },
			}}
		/>,
	);
	expect(screen.getByRole("status").textContent).toContain("Linear");
});

it("shows each new secret once, one after the other", async () => {
	const api = createFakeHelm(
		{
			...demoState(NOW),
			setup: [
				{
					...demoSetup(),
					change: {
						...demoSetup().change,
						connections: [
							{ ref: "c1", name: "Een", url: "https://one.example.com/h" },
							{ ref: "c2", name: "Twee", url: "https://two.example.com/h" },
						],
					},
				},
			],
		},
		{ latencyMs: 0, deliveryMs: 0, now: () => NOW },
	);
	inApp(<SetupSecrets />, api);
	await act(() => api.answer({ itemId: "setup-1", optionId: "approve" }));
	expect(screen.getByText("1 van 2 · Een · one.example.com")).toBeTruthy();
	fireEvent.click(screen.getByText("Ik heb het bewaard"));
	expect(screen.getByText("2 van 2 · Twee · two.example.com")).toBeTruthy();
	fireEvent.click(screen.getByText("Ik heb het bewaard"));
	expect(screen.queryByText("Ik heb het bewaard")).toBeNull();
});
