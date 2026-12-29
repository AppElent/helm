import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import type { HelmApi } from "../../lib/helm/api";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState, sourceScenario } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider } from "../answering/answer-queue";
import { blankForm, formFromSource, type SourceForm } from "./form";
import { TestPanel } from "./TestPanel";

const NOW = Date.UTC(2026, 11, 4, 12);

function renderPanel(api: HelmApi, form: SourceForm, runOnOpen = true) {
	return render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						<TestPanel
							connectionId="c-linear"
							form={form}
							provider="Linear"
							runOnOpen={runOnOpen}
						/>
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
}

const source = () => {
	const found = demoState(NOW).connections[0]?.sources[1];
	if (!found) throw new Error("seed changed");
	return found;
};

it("runs an existing source on open and shows the matches, unsure first", async () => {
	const api = createFakeHelm(demoState(NOW), { latencyMs: 0 });
	renderPanel(api, formFromSource(source()));
	expect(await screen.findByText(/issues passen$/)).toBeInTheDocument();
	expect(screen.getByText(/getest om .* twijfel/)).toBeInTheDocument();
	expect(screen.getAllByRole("listitem").length).toBeGreaterThan(0);
});

it("warns when the rule is too broad and still shows 200 of them", async () => {
	const api = createFakeHelm(demoState(NOW), { latencyMs: 0 });
	renderPanel(api, blankForm());
	expect(await screen.findByText("200 van 1240")).toBeInTheDocument();
	expect(screen.getByRole("status")).toHaveTextContent(
		"1240 issues passen. Helm toont er hoogstens 200",
	);
});

it("waits for Test on a new source, not on open", () => {
	const api = createFakeHelm(demoState(NOW), { latencyMs: 0 });
	renderPanel(api, blankForm(), false);
	expect(screen.getByRole("button", { name: "Test" })).toBeEnabled();
	expect(screen.queryByText(/issues passen/)).not.toBeInTheDocument();
});

it("says the provider is not responding and retries", async () => {
	const api = createFakeHelm(demoState(NOW), { latencyMs: 0 });
	api.setOffline(true);
	renderPanel(api, formFromSource(source()));
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Linear antwoordt niet.",
	);
	api.setOffline(false);
	fireEvent.click(screen.getByRole("button", { name: "Opnieuw" }));
	expect(await screen.findByText(/issues passen$/)).toBeInTheDocument();
	expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("offers to connect again when access was revoked", async () => {
	const state = sourceScenario("linear-revoked", NOW);
	if (!state) throw new Error("scenario missing");
	const api = createFakeHelm(state, { latencyMs: 0 });
	renderPanel(api, formFromSource(source()));
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Toegang tot Linear is ingetrokken.",
	);
	fireEvent.click(screen.getByRole("button", { name: "Opnieuw verbinden" }));
	expect(await screen.findByText(/issues passen$/)).toBeInTheDocument();
});

it("says Linear asks to wait when it rate-limits the test (APP-2203)", async () => {
	const api = createFakeHelm(demoState(NOW), { latencyMs: 0 });
	const realTest = api.testSource;
	let limited = true;
	api.testSource = (input) =>
		limited
			? Promise.reject(
					Object.assign(new Error("rateLimited"), {
						data: { code: "providerRateLimited" },
					}),
				)
			: realTest(input);
	renderPanel(api, formFromSource(source()));
	const alert = await screen.findByRole("alert");
	expect(alert).toHaveTextContent("Linear vraagt je even te wachten.");
	expect(alert).not.toHaveTextContent("antwoordt niet");
	limited = false;
	fireEvent.click(screen.getByRole("button", { name: "Opnieuw" }));
	expect(await screen.findByText(/issues passen$/)).toBeInTheDocument();
});
