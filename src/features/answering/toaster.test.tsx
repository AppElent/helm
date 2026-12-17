// The one toast (state S4): which one shows, and for how long.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { AnswerQueueProvider, UNDO_MS, useAnswerQueue } from "./answer-queue";
import { Toaster } from "./toaster";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));

let queue: ReturnType<typeof useAnswerQueue>;
function Probe() {
	queue = useAnswerQueue();
	return null;
}

function setup() {
	const api = createFakeHelm(demoState(Date.now()), {
		latencyMs: 0,
		deliveryMs: 0,
	});
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={stubSession()}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						<Probe />
						<Toaster />
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
	return api;
}

async function failASend(api: ReturnType<typeof createFakeHelm>) {
	api.setOffline(true);
	act(() =>
		queue.choose({
			kind: "item",
			itemId: "app-505",
			optionId: "works",
			label: "Werkt",
			displayId: "APP-505",
			section: "test",
		}),
	);
	await act(async () => vi.advanceTimersByTime(UNDO_MS));
	expect(queue.failed?.itemId).toBe("app-505");
}

const toast = () => screen.getByTestId("toast").textContent ?? "";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("shows a notice for 5 seconds", async () => {
	setup();
	act(() => queue.notify("Bewaard"));
	await act(async () => vi.advanceTimersByTime(4900));
	expect(toast()).toContain("Bewaard");
	await act(async () => vi.advanceTimersByTime(200));
	expect(screen.queryByTestId("toast")).toBeNull();
});

it("keeps a failed send over a notice", async () => {
	const api = setup();
	await failASend(api);
	act(() => queue.notify("Bewaard"));
	expect(toast()).toContain("APP-505");
	expect(toast()).not.toContain("Bewaard");
});

it("counts a notice's 5 seconds only once it shows", async () => {
	setup();
	act(() =>
		queue.choose({
			kind: "item",
			itemId: "app-505",
			optionId: "works",
			label: "Werkt",
			displayId: "APP-505",
			section: "test",
		}),
	);
	act(() => queue.notify("Bewaard"));
	// Behind the pending answer's countdown.
	expect(toast()).not.toContain("Bewaard");
	await act(async () => vi.advanceTimersByTime(UNDO_MS));
	expect(toast()).toContain("Bewaard");
	await act(async () => vi.advanceTimersByTime(4900));
	expect(toast()).toContain("Bewaard");
	await act(async () => vi.advanceTimersByTime(200));
	expect(screen.queryByTestId("toast")).toBeNull();
});

it("keeps a notice with an action until it is used", async () => {
	setup();
	const run = vi.fn();
	act(() => queue.notify("Niet bewaard", { label: "Opnieuw", run }));
	await act(async () => vi.advanceTimersByTime(60_000));
	fireEvent.click(screen.getByRole("button", { name: "Opnieuw" }));
	expect(run).toHaveBeenCalledOnce();
	expect(screen.queryByTestId("toast")).toBeNull();
});
