import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import type { HelmApi } from "../../lib/helm/api";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider, useAnswerQueue } from "../answering/answer-queue";
import { TriagedTable } from "./TriagedTable";

const NOW = Date.UTC(2026, 11, 4, 12);

/** The toast as the Toaster shows it, without the router it needs. */
function Notice() {
	const { notice } = useAnswerQueue();
	if (!notice) return null;
	return (
		<div role="status">
			{notice.message}
			{notice.action ? (
				<button type="button" onClick={notice.action.run}>
					{notice.action.label}
				</button>
			) : null}
		</div>
	);
}

function renderTable(api: HelmApi) {
	return render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						<TriagedTable />
						<Notice />
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
}

function state(appLocked = false) {
	const seed = demoState(NOW);
	return {
		...seed,
		issues: seed.issues.map((issue) =>
			issue.id === "t-832" ? { ...issue, appLocked } : issue,
		),
	};
}

it("puts a failed edit back and offers it again with Opnieuw", async () => {
	const api = createFakeHelm(state(), { latencyMs: 0 });
	renderTable(api);
	const priority = (await screen.findByLabelText(
		"Prio APP-832",
	)) as HTMLSelectElement;
	expect(priority.value).toBe("low");

	api.setOffline(true);
	await act(async () => {
		fireEvent.change(priority, { target: { value: "urgent" } });
	});
	expect(await screen.findByRole("status")).toHaveTextContent(
		"Kon prio niet aanpassen in Linear.",
	);
	expect(priority.value).toBe("low");

	api.setOffline(false);
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Opnieuw" }));
	});
	expect(
		((await screen.findByLabelText("Prio APP-832")) as HTMLSelectElement).value,
	).toBe("urgent");
});

it("keeps App read-only when the source reads it from the team", async () => {
	renderTable(createFakeHelm(state(true), { latencyMs: 0 }));
	expect(await screen.findByLabelText("App APP-832")).toBeDisabled();
	expect(screen.getByLabelText("Prio APP-832")).toBeEnabled();
});
