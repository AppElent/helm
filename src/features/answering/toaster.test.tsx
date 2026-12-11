// The one toast (state S4) when a failed send and a T3-start notice meet
// (APP-1209): the notice with its undo shows over the older failure, its
// 5 seconds count only while it shows, and the failure comes back after.
import { act, render, screen } from "@testing-library/react";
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

it("shows a T3-start notice with its undo over an older failed send", async () => {
	const api = setup();
	await failASend(api);
	const undo = vi.fn();
	act(() =>
		queue.notify(
			"T3-start is nu Webhook · T3",
			{ label: "Ongedaan maken", run: undo },
			{
				body: "Webhook · OpenBot krijgt geen startverzoeken meer.",
				expires: true,
			},
		),
	);
	expect(toast()).toContain("T3-start is nu Webhook · T3");
	act(() => screen.getByRole("button", { name: "Ongedaan maken" }).click());
	expect(undo).toHaveBeenCalledOnce();
	// The failed send is still there for a retry.
	expect(toast()).toContain("APP-505");
});

it("goes away after its 5 seconds, and the failed send shows again", async () => {
	const api = setup();
	await failASend(api);
	act(() =>
		queue.notify(
			"Geen T3-start meer",
			{ label: "Ongedaan maken", run() {} },
			{
				expires: true,
			},
		),
	);
	await act(async () => vi.advanceTimersByTime(4900));
	expect(toast()).toContain("Geen T3-start meer");
	await act(async () => vi.advanceTimersByTime(200));
	expect(toast()).not.toContain("Geen T3-start meer");
	expect(toast()).toContain("APP-505");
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
	act(() =>
		queue.notify(
			"Geen T3-start meer",
			{ label: "Ongedaan maken", run() {} },
			{
				expires: true,
			},
		),
	);
	// Behind the pending answer's countdown.
	expect(toast()).not.toContain("Geen T3-start meer");
	await act(async () => vi.advanceTimersByTime(UNDO_MS));
	expect(toast()).toContain("Geen T3-start meer");
	await act(async () => vi.advanceTimersByTime(4900));
	expect(toast()).toContain("Geen T3-start meer");
});
