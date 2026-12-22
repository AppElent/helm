import type { SourceCatalog, SourceFields } from "@helm/core/sources";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import type { HelmApi } from "../../lib/helm/api";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider, useAnswerQueue } from "../answering/answer-queue";
import { resetFilterStore } from "../inbox/filter-store";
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

beforeEach(() => {
	act(() => resetFilterStore());
});

it("filters Triaged with the shared search; Twijfel and Alles follow it (APP-1976)", async () => {
	renderTable(createFakeHelm(state(), { latencyMs: 0 }));
	await screen.findByLabelText("Prio APP-832");
	await act(async () => {
		fireEvent.change(screen.getByRole("searchbox"), {
			target: { value: "sentry" },
		});
	});
	expect(
		screen.getByText("Convex-fouten in de client komen niet in Sentry"),
	).toBeTruthy();
	expect(screen.queryByLabelText("Prio APP-832")).toBeNull();
	expect(
		screen.getByRole("radio", { name: /Twijfel/ }).parentElement,
	).toHaveTextContent(/1$/);

	await act(async () => {
		fireEvent.change(screen.getByRole("searchbox"), {
			target: { value: "niets past" },
		});
	});
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Wis filters" }));
	});
	expect(await screen.findByLabelText("Prio APP-832")).toBeTruthy();
});

it("says the filters hide Twijfel's rows when only certain ones match", async () => {
	renderTable(createFakeHelm(state(), { latencyMs: 0 }));
	await screen.findByLabelText("Prio APP-832");
	await act(async () => {
		fireEvent.change(screen.getByRole("searchbox"), {
			target: { value: "runbook voor Helm" },
		});
	});
	expect(screen.getByText("Niets past bij deze filters")).toBeTruthy();
	await act(async () => {
		fireEvent.click(screen.getByRole("radio", { name: /Alles/ }));
	});
	expect(screen.getByText("Developer Home: runbook voor Helm")).toBeTruthy();
});

it("leaves Blokkeert werk and Tijd out of the panel: issues have neither", async () => {
	renderTable(createFakeHelm(state(), { latencyMs: 0 }));
	await screen.findByLabelText("Prio APP-832");
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
	});
	expect(screen.getByRole("dialog")).toBeTruthy();
	expect(
		screen.queryByRole("radiogroup", { name: "Blokkeert werk" }),
	).toBeNull();
	expect(screen.queryByRole("radiogroup", { name: "Tijd" })).toBeNull();
	expect(screen.getByRole("radiogroup", { name: "Wacht" })).toBeTruthy();
});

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

/** APP-832 pulled by source s2 with these fields. */
function pulled(fields: SourceFields, app?: string) {
	const seed = state();
	return {
		...seed,
		issues: seed.issues.map((issue) =>
			issue.id === "t-832"
				? { ...issue, sourceId: "s2", ...(app ? { app } : {}) }
				: issue,
		),
		connections: seed.connections.map((c) => ({
			...c,
			sources: c.sources.map((s) => (s.id === "s2" ? { ...s, fields } : s)),
		})),
	};
}

const RISK_FIELDS: SourceFields = {
	app: { from: "project" },
	type: { labelGroup: "g-type" },
	risk: { labelGroup: "g-risk" },
};

const CATALOG: SourceCatalog = {
	viewerId: "me",
	teams: [{ id: "t-app", key: "APP", name: "AppElent" }],
	projects: [
		{ id: "p-arcade", name: "Arcade Club", teamIds: ["t-app"] },
		{ id: "p-long", name: `Platform ${"x".repeat(70)}`, teamIds: ["t-app"] },
	],
	labels: [
		{ id: "g-risk", name: "Risk", color: "", isGroup: true },
		{ id: "r-low", name: "low", color: "", isGroup: false, parentId: "g-risk" },
		{
			id: "r-high",
			name: "high",
			color: "",
			isGroup: false,
			parentId: "g-risk",
		},
		{ id: "g-type", name: "Type", color: "", isGroup: true },
		{ id: "y-bug", name: "Bug", color: "", isGroup: false, parentId: "g-type" },
	],
	states: [],
	users: [],
};

const options = (select: HTMLElement) =>
	[...(select as HTMLSelectElement).options].map((option) => option.value);

it("offers only the risk tiers the source's group has a label for (APP-1327)", async () => {
	const api = createFakeHelm(pulled(RISK_FIELDS), { latencyMs: 0 });
	renderTable({ ...api, sourceOptions: async () => CATALOG });
	await act(async () => {});
	expect(options(screen.getByLabelText("Risico APP-832"))).toEqual([
		"low",
		"high",
	]);
});

it("says the choices are loading instead of offering values that fail (APP-1327)", async () => {
	const api = createFakeHelm(pulled(RISK_FIELDS), { latencyMs: 0 });
	renderTable({ ...api, sourceOptions: () => new Promise(() => {}) });
	for (const field of ["App", "Risico", "Soort"]) {
		const select = await screen.findByLabelText(`${field} APP-832: Laden…`);
		expect(select).toBeDisabled();
		expect(options(select)).toHaveLength(1);
	}
});

it("says the choices are not available when the catalog failed, and loads again on retry (APP-1327)", async () => {
	const api = createFakeHelm(pulled(RISK_FIELDS), { latencyMs: 0 });
	let fail = true;
	renderTable({
		...api,
		sourceOptions: async () => {
			if (fail) throw new Error("down");
			return CATALOG;
		},
	});
	expect(
		await screen.findByLabelText("App APP-832: Niet beschikbaar"),
	).toBeDisabled();
	expect(
		screen.getByText("Kon de keuzes uit Linear niet laden"),
	).toBeInTheDocument();
	fail = false;
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Opnieuw proberen" }));
	});
	expect(screen.getByLabelText("App APP-832")).toBeEnabled();
	expect(screen.queryByText("Kon de keuzes uit Linear niet laden")).toBeNull();
});

/** One provider (one session); the table mounts, leaves and comes back. */
function Switcher({ api, shown }: { api: HelmApi; shown: boolean }) {
	return (
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						{shown ? <TriagedTable /> : null}
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>
	);
}

it("reads a connection's catalog once across remounts, and again after a failure (APP-1328)", async () => {
	const api = createFakeHelm(pulled(RISK_FIELDS), { latencyMs: 0 });
	let calls = 0;
	let fail = true;
	const counting: HelmApi = {
		...api,
		sourceOptions: async () => {
			calls += 1;
			if (fail) throw new Error("down");
			return CATALOG;
		},
	};
	const view = render(<Switcher api={counting} shown />);
	// A failed read shows "not available" and is not kept.
	expect(
		await screen.findByLabelText("App APP-832: Niet beschikbaar"),
	).toBeDisabled();
	expect(calls).toBe(1);
	fail = false;
	view.rerender(<Switcher api={counting} shown={false} />);
	view.rerender(<Switcher api={counting} shown />);
	await act(async () => {});
	expect(screen.getByLabelText("App APP-832")).toBeEnabled();
	expect(calls).toBe(2);
	// Later visits reuse it, already filled on the first frame.
	for (let visit = 0; visit < 3; visit++) {
		view.rerender(<Switcher api={counting} shown={false} />);
		view.rerender(<Switcher api={counting} shown />);
		expect(screen.getByLabelText("App APP-832")).toBeEnabled();
	}
	await act(async () => {});
	expect(calls).toBe(2);
});

it("offers a long project by its full name, selected for the row's cut value (APP-1327)", async () => {
	const long = CATALOG.projects[1]?.name ?? "";
	const api = createFakeHelm(pulled(RISK_FIELDS, long.slice(0, 60)), {
		latencyMs: 0,
	});
	renderTable({ ...api, sourceOptions: async () => CATALOG });
	await act(async () => {});
	const app = screen.getByLabelText("App APP-832") as HTMLSelectElement;
	expect(options(app)).toEqual(["Arcade Club", long]);
	expect(app.value).toBe(long);
});

it("keeps an edit's value until the row carries it (APP-1327)", async () => {
	const api = createFakeHelm(pulled(RISK_FIELDS), { latencyMs: 0 });
	// The provider took the edit; the subscription has not shown it yet.
	renderTable({
		...api,
		sourceOptions: async () => CATALOG,
		editIssue: async () => {},
	});
	await act(async () => {});
	const risk = screen.getByLabelText("Risico APP-832") as HTMLSelectElement;
	expect(risk.value).toBe("high");
	await act(async () => {
		fireEvent.change(risk, { target: { value: "low" } });
	});
	await act(async () => {});
	expect(risk.value).toBe("low");
});
