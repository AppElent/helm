import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { type Session, SessionProvider, stubSession } from "../../lib/session";
import {
	AnswerQueueProvider,
	type Choice,
	UNDO_MS,
	useAnswerQueue,
} from "./answer-queue";

const TEST: Choice = {
	kind: "item",
	itemId: "app-505",
	optionId: "works",
	label: "Werkt",
	name: "APP-505",
	section: "test",
};
const MERGE: Choice = {
	kind: "item",
	itemId: "app-356",
	optionId: "merge",
	label: "Mergen",
	name: "APP-356",
	section: "merge",
};

let queue: ReturnType<typeof useAnswerQueue>;
function Probe() {
	queue = useAnswerQueue();
	return (
		<p>
			{queue.pending ? `pending ${queue.pending.itemId}` : "idle"}
			{queue.confirming ? ` confirming ${queue.confirming.itemId}` : ""}
		</p>
	);
}

function setup(session: Session = stubSession()) {
	const api = createFakeHelm(demoState(Date.now()), {
		latencyMs: 0,
		deliveryMs: 0,
	});
	const answer = vi.spyOn(api, "answer");
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<SessionProvider value={session}>
				<HelmDataProvider api={api}>
					<AnswerQueueProvider>
						<Probe />
					</AnswerQueueProvider>
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
	return { api, answer };
}

describe("the answering flow", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("waits 5 seconds before sending, so the answer can be undone", async () => {
		const { answer } = setup();
		act(() => queue.choose(TEST));
		expect(screen.getByText("pending app-505")).toBeInTheDocument();
		await act(async () => vi.advanceTimersByTime(UNDO_MS - 1));
		expect(answer).not.toHaveBeenCalled();
		await act(async () => vi.advanceTimersByTime(1));
		expect(answer).toHaveBeenCalledWith(
			expect.objectContaining({ itemId: "app-505", optionId: "works" }),
		);
		expect(screen.getByText("idle")).toBeInTheDocument();
	});

	it("starts no answer while the item's note without an answer is on its way (APP-1833)", async () => {
		const { answer } = setup();
		act(() => queue.setNoteSending(TEST.itemId, true));
		expect(queue.isNoteSending(TEST.itemId)).toBe(true);
		act(() => queue.choose(TEST));
		expect(screen.getByText("idle")).toBeInTheDocument();
		act(() => queue.setNoteSending(TEST.itemId, false));
		act(() => queue.choose(TEST));
		expect(screen.getByText("pending app-505")).toBeInTheDocument();
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(answer).toHaveBeenCalledTimes(1);
	});

	it("clears a note only while it still holds the sent text", () => {
		setup();
		act(() => queue.setNote(TEST.itemId, "Nieuwer"));
		act(() => queue.clearNote(TEST.itemId, "Ouder"));
		expect(queue.note(TEST.itemId)).toBe("Nieuwer");
		act(() => queue.clearNote(TEST.itemId, "Nieuwer"));
		expect(queue.note(TEST.itemId)).toBe("");
	});

	it("sends nothing when the answer is undone", async () => {
		const { answer } = setup();
		act(() => queue.choose(TEST));
		act(() => queue.undo());
		await act(async () => vi.advanceTimersByTime(UNDO_MS * 2));
		expect(answer).not.toHaveBeenCalled();
	});

	it("sends the earlier answer at once when a newer one starts", async () => {
		const { answer } = setup();
		act(() => queue.choose(TEST));
		await act(async () =>
			queue.choose({
				...TEST,
				itemId: "app-219",
				optionId: "a",
				name: "APP-219",
			}),
		);
		expect(answer).toHaveBeenCalledTimes(1);
		expect(screen.getByText("pending app-219")).toBeInTheDocument();
	});

	it("cancels a waiting reversal instead of sending it early (APP-1623)", async () => {
		const { api, answer } = setup();
		const reverse = vi.spyOn(api, "reverse");
		act(() =>
			queue.choose({
				kind: "reverse",
				itemId: "app-219",
				answerId: "an_1",
				label: "APP-219",
				name: "APP-219",
				agent: "Claude",
				section: "test",
			}),
		);
		await act(async () => queue.choose(TEST));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(reverse).not.toHaveBeenCalled();
		expect(answer).toHaveBeenCalledTimes(1);
		expect(queue.notice?.message).toMatch(
			/^Terugdraaien van APP-219 niet verstuurd/,
		);
	});

	it("clears the reversal's not-sent notice once a new reversal starts", async () => {
		const { api } = setup();
		const reverse = vi.spyOn(api, "reverse").mockResolvedValue();
		const reversal: Choice = {
			kind: "reverse",
			itemId: "app-219",
			answerId: "an_1",
			label: "APP-219",
			name: "APP-219",
			agent: "Claude",
			section: "test",
		};
		act(() => queue.choose(reversal));
		await act(async () => queue.choose(TEST));
		expect(queue.notice?.message).toMatch(/^Terugdraaien van APP-219/);
		// Reverse it again within 5 s: the old notice may not show after it.
		act(() => queue.choose(reversal));
		expect(queue.notice).toBeNull();
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(reverse).toHaveBeenCalledTimes(1);
		expect(queue.notice).toBeNull();
	});

	it("keeps another notice when a reversal starts", () => {
		setup();
		act(() => queue.notify("Opnieuw verstuurd"));
		act(() =>
			queue.choose({
				kind: "reverse",
				itemId: "app-219",
				answerId: "an_1",
				label: "APP-219",
				name: "APP-219",
				agent: "Claude",
				section: "test",
			}),
		);
		expect(queue.notice?.message).toBe("Opnieuw verstuurd");
	});

	it("asks for a recent sign-in before a merge, and starts once confirmed", async () => {
		const { answer } = setup();
		act(() => queue.choose(MERGE));
		expect(screen.getByText("idle confirming app-356")).toBeInTheDocument();
		await act(async () => queue.confirm());
		expect(screen.getByText("pending app-356")).toBeInTheDocument();
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(answer).toHaveBeenCalledWith(
			expect.objectContaining({
				itemId: "app-356",
				recentSignInAt: expect.any(Number),
				// The server checks the sign-in itself, from Clerk's token.
				sessionToken: "stub-session-token",
			}),
		);
	});

	it("sends no session token with an answer that needs no sign-in", async () => {
		const { answer } = setup();
		act(() => queue.choose(TEST));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(answer).toHaveBeenCalledWith(
			expect.objectContaining({ itemId: "app-505", sessionToken: undefined }),
		);
	});

	it("sends nothing when the sign-in is cancelled", async () => {
		const { answer } = setup(
			stubSession({ confirmIdentity: async () => false }),
		);
		act(() => queue.choose(MERGE));
		await act(async () => queue.confirm());
		expect(screen.getByText("idle")).toBeInTheDocument();
		expect(queue.notice?.message).toBe(
			"Bevestigen lukte niet. Er is niets verstuurd.",
		);
		await act(async () => vi.advanceTimersByTime(UNDO_MS * 2));
		expect(answer).not.toHaveBeenCalled();
	});

	it("keeps a failed send for a retry", async () => {
		const { api } = setup();
		api.setOffline(true);
		act(() => queue.choose(TEST));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(queue.failed?.itemId).toBe("app-505");
		api.setOffline(false);
		await act(async () => queue.retry());
		expect(queue.failed).toBeNull();
		expect(api.getSnapshot()?.items.some((i) => i.id === "app-505")).toBe(
			false,
		);
	});

	it("retries a failed answer only after the item's note is saved (APP-1833)", async () => {
		const { api, answer } = setup();
		api.setOffline(true);
		act(() => queue.choose(TEST));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		api.setOffline(false);
		answer.mockClear();
		act(() => queue.setNoteSending(TEST.itemId, true));
		await act(async () => queue.retry());
		expect(answer).not.toHaveBeenCalled();
		expect(queue.failed?.itemId).toBe("app-505");
		act(() => queue.setNoteSending(TEST.itemId, false));
		await act(async () => queue.retry());
		expect(answer).toHaveBeenCalledTimes(1);
	});

	it("sends the item version and head the user saw", async () => {
		const { answer } = setup();
		act(() => queue.choose({ ...TEST, version: 7, headSha: "abc" }));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(answer).toHaveBeenCalledWith(
			expect.objectContaining({ itemVersion: 7, headSha: "abc" }),
		);
	});

	it("offers no retry when the item changed since the user chose", async () => {
		const { api, answer } = setup();
		vi.spyOn(api, "answer").mockRejectedValueOnce({
			data: { code: "itemChanged" },
		});
		act(() => queue.choose(TEST));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(queue.failed).toMatchObject({ itemId: "app-505", retryable: false });
		answer.mockClear();
		await act(async () => queue.retry());
		expect(answer).not.toHaveBeenCalled();
	});

	it("pauses for a note, and sends the note with the answer", async () => {
		const { answer } = setup();
		act(() => queue.choose(TEST));
		act(() => queue.addNote());
		expect(queue.noteFocusFor).toBe("app-505");
		act(() => queue.setNote("app-505", "Login werkt"));
		await act(async () => vi.advanceTimersByTime(UNDO_MS * 2));
		expect(answer).not.toHaveBeenCalled();
		await act(async () => queue.sendNow());
		expect(answer).toHaveBeenCalledWith(
			expect.objectContaining({ itemId: "app-505", note: "Login werkt" }),
		);
	});

	it("ignores a sign-in that finishes after the merge was cancelled", async () => {
		let finish: (ok: boolean) => void = () => {};
		const { answer } = setup(
			stubSession({
				confirmIdentity: () => new Promise<boolean>((r) => (finish = r)),
			}),
		);
		act(() => queue.choose(MERGE));
		let confirmed: Promise<void> = Promise.resolve();
		act(() => {
			confirmed = queue.confirm();
		});
		act(() => queue.cancelConfirm());
		await act(async () => {
			finish(true);
			await confirmed;
		});
		expect(screen.getByText("idle")).toBeInTheDocument();
		await act(async () => vi.advanceTimersByTime(UNDO_MS * 2));
		expect(answer).not.toHaveBeenCalled();
	});

	it("keeps every failed answer for a retry, and puts its row back", async () => {
		const { api } = setup();
		api.setOffline(true);
		act(() => queue.choose(TEST));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		act(() =>
			queue.choose({
				...TEST,
				itemId: "app-219",
				optionId: "more",
				name: "APP-219",
			}),
		);
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(queue.failed?.itemId).toBe("app-219");
		expect(queue.isBusy("app-505")).toBe(false);
		api.setOffline(false);
		await act(async () => queue.retry());
		expect(queue.failed?.itemId).toBe("app-505");
		await act(async () => queue.retry());
		expect(queue.failed).toBeNull();
		expect(queue.isBusy("app-505")).toBe(false);
	});

	it("replaces a paused merge with a different answer, without sending the merge", async () => {
		const { answer } = setup();
		act(() => queue.choose(MERGE));
		await act(async () => queue.confirm());
		act(() => queue.addNote());
		await act(async () =>
			queue.choose({ ...MERGE, optionId: "later", label: "Niet nu" }),
		);
		expect(answer).not.toHaveBeenCalled();
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(answer).toHaveBeenCalledTimes(1);
		expect(answer).toHaveBeenCalledWith(
			expect.objectContaining({ itemId: "app-356", optionId: "later" }),
		);
	});

	it("withdraws a paused merge when another answer still needs a sign-in", async () => {
		let allowed = true;
		const { answer } = setup(
			stubSession({
				recentSignInAt: () => (allowed ? Date.now() : undefined),
			}),
		);
		act(() => queue.choose(MERGE));
		act(() => queue.addNote());
		allowed = false;
		act(() => queue.choose({ ...MERGE, optionId: "later", label: "Niet nu" }));
		expect(screen.getByText("idle confirming app-356")).toBeInTheDocument();
		act(() => queue.cancelConfirm());
		await act(async () => vi.advanceTimersByTime(UNDO_MS * 2));
		expect(answer).not.toHaveBeenCalled();
	});

	it("never retries an old answer once the item got a newer one", async () => {
		const { api, answer } = setup();
		api.setOffline(true);
		act(() => queue.choose(TEST));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(queue.failed?.itemId).toBe("app-505");
		api.setOffline(false);
		act(() =>
			queue.choose({ ...TEST, optionId: "problem", label: "Probleem" }),
		);
		act(() => queue.undo());
		expect(queue.failed).toBeNull();
		answer.mockClear();
		await act(async () => queue.retry());
		expect(answer).not.toHaveBeenCalled();
	});

	it("ignores the outcome of a send the user has since replaced", async () => {
		let reject: (e: unknown) => void = () => {};
		const { api } = setup();
		vi.spyOn(api, "answer").mockImplementationOnce(
			() => new Promise((_, r) => (reject = r)),
		);
		act(() => queue.choose(TEST));
		await act(async () => vi.advanceTimersByTime(UNDO_MS));
		expect(queue.isSending("app-505")).toBe(true);
		act(() =>
			queue.choose({ ...TEST, optionId: "problem", label: "Probleem" }),
		);
		await act(async () => reject({ data: { code: "recentSignInRequired" } }));
		expect(queue.confirming).toBeNull();
		expect(queue.failed).toBeNull();
	});
});
