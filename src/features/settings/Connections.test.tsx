import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState, type HelmState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider } from "../answering/answer-queue";
import { ConnectionsTab } from "./Connections";

const NOW = Date.UTC(2026, 11, 8, 12);

function renderTab(connections: HelmState["connections"]) {
	const api = createFakeHelm(
		{ ...demoState(NOW), items: [], connections },
		{ latencyMs: 0, now: () => NOW },
	);
	const snapshot = api.getSnapshot();
	if (!snapshot) throw new Error("the fake has no snapshot");
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						<ConnectionsTab snapshot={snapshot} />
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
}

/** Only callbacks: other kinds link into the router. */
function openBot() {
	const callback = demoState(NOW).connections.find((c) => c.id === "c-openbot");
	if (!callback) throw new Error("seed has no OpenBot callback");
	return callback;
}

it("shows a callback with its secret and last delivery, without a switch", () => {
	renderTab([openBot()]);
	expect(screen.getByText("OpenBot")).toBeTruthy();
	expect(screen.getByText(/a91f.*laatste/)).toBeTruthy();
	expect(screen.queryByRole("switch")).toBeNull();
	expect(screen.queryByText(/T3-start/)).toBeNull();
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
