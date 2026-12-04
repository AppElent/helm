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

it("offers every label in the source's Soort group, also custom ones", async () => {
	const seed = state();
	const api = createFakeHelm(
		{
			...seed,
			issues: seed.issues.map((issue) =>
				issue.id === "t-832" ? { ...issue, sourceId: "s2" } : issue,
			),
			connections: seed.connections.map((c) => ({
				...c,
				sources: c.sources.map((s) =>
					s.id === "s2"
						? { ...s, fields: { type: { labelGroup: "g-type" } } }
						: s,
				),
			})),
		},
		{ latencyMs: 0 },
	);
	const catalog = await api.sourceOptions("c-linear");
	renderTable({
		...api,
		sourceOptions: async () => ({
			...catalog,
			labels: [
				...catalog.labels,
				{
					id: "l-incident",
					name: "Incident",
					color: "#eb5757",
					isGroup: false,
					parentId: "g-type",
				},
			],
		}),
	});
	const type = (await screen.findByLabelText(
		"Soort APP-832",
	)) as HTMLSelectElement;
	await act(async () => {});
	const options = [...type.options].map((option) => option.value);
	expect(options).toEqual(["bug", "chore", "Incident", "improvement"]);
});
