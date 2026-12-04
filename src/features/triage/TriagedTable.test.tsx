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

it("offers App's destinations from the source's connection, also when no row has one", async () => {
	const seed = state();
	const api = createFakeHelm(
		{
			...seed,
			// One unassigned issue; no other row names an App.
			items: seed.items.map(({ app: _app, ...item }) => item),
			issues: seed.issues
				.filter((issue) => issue.id === "t-1044")
				.map((issue) => ({ ...issue, sourceId: "s2" })),
			connections: seed.connections.map((c) => ({
				...c,
				sources: c.sources.map((s) =>
					s.id === "s2" ? { ...s, fields: { app: { from: "project" } } } : s,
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
			projects: [
				{ id: "p-helm", name: "Helm", teamIds: ["t-app"] },
				{ id: "p-foundry", name: "Foundry", teamIds: ["t-ops"] },
				{ id: "p-gather", name: "Gather", teamIds: ["t-app", "t-ops"] },
			],
		}),
	});
	const app = (await screen.findByLabelText(
		"App APP-1044",
	)) as HTMLSelectElement;
	await act(async () => {});
	// Foundry belongs to another team: the issue cannot move there.
	expect([...app.options].map((option) => option.value)).toEqual([
		"",
		"Gather",
		"Helm",
	]);
});
