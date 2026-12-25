import { errorMessage } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import { needsRecentSignIn } from "@helm/core/inbox";
import type { RoundDrafts } from "@helm/core/test-checks";
import type { SectionKey } from "@helm/core/view";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useHelmApi } from "../../lib/helm";
import { useMessages } from "../../lib/i18n";
import { useSession } from "../../lib/session";

/**
 * The answering flow (designs/helm_final.md "Answering flow", "Recent
 * confirmation"): a choice waits 5 seconds with undo before it is sent; merge
 * and release first ask for a recent sign-in. One answer is pending at a
 * time; a newer one commits the earlier one at once.
 */
export const UNDO_MS = 5000;

export type Choice =
	| {
			kind: "item";
			itemId: string;
			optionId: string;
			checkResults?: import("@helm/core/test-checks").CheckResult[];
			label: string;
			/** How the toast names the item: its issues, else its title (APP-2003). */
			name: string;
			section: SectionKey;
			/** The item's version and PR head when the user chose. */
			version?: number;
			headSha?: string;
	  }
	| {
			kind: "issue";
			itemId: string;
			action: "confirm" | "goAhead";
			label: string;
			/** The issue's key. */
			name: string;
			section: SectionKey;
	  }
	| {
			/** "Terugdraaien" (APP-1623): replaces an answer given on the user's behalf. */
			kind: "reverse";
			itemId: string;
			answerId: string;
			/** The user's own answer; absent for "Later beslissen". */
			optionId?: string;
			/** The new answer's label, or the item's name for "Later beslissen". */
			label: string;
			name: string;
			/** Who gets the new answer, for "Gaat over 5 s naar {agent}". */
			agent: string;
			note?: string;
			section: SectionKey;
			version?: number;
			headSha?: string;
	  };

/** Whether a choice needs a sign-in from the last 5 minutes before it is sent. */
export function choiceNeedsSignIn(choice: Choice): boolean {
	if (choice.kind === "issue") return false;
	if (choice.kind === "reverse" && choice.optionId === undefined) return false;
	return needsRecentSignIn(choice.section);
}

/** In its undo window; `paused` while the note is being written ("+ notitie"). */
type Pending = Choice & { deadline: number; paused: boolean };
/** `retryable` is false when the item changed or closed: sending again cannot work. */
type Failed = Choice & { message: string; retryable: boolean };

/** Refusals about the item itself; the user looks at it again instead of retrying. */
const FINAL_CODES = new Set([
	"itemChanged",
	"headMoved",
	"itemClosed",
	"setupStale",
]);
export type Notice = {
	id: number;
	message: string;
	action?: { label: string; run: () => void };
};

type AnswerQueue = {
	roundDrafts: RoundDrafts;
	pending: Pending | null;
	/** The newest failed send; every failed choice is kept until sent or dismissed. */
	failed: Failed | null;
	confirming: Choice | null;
	notice: Notice | null;
	/** Being sent right now: its answer can no longer be changed. */
	isSending(itemId: string): boolean;
	/** Pending or being sent: the row stays out of the lists. A failed one comes back. */
	isBusy(itemId: string): boolean;
	note(itemId: string): string;
	setNote(itemId: string, text: string): void;
	/** Clears the item's note only while it still holds `text`: a newer draft stays. */
	clearNote(itemId: string, text: string): void;
	/**
	 * A note without an answer is on its way (APP-1833). Kept here, not on the
	 * page, so it survives leaving and reopening the item: no answer to the
	 * item starts, from any list, and the note cannot be sent twice.
	 */
	isNoteSending(itemId: string): boolean;
	setNoteSending(itemId: string, sending: boolean): void;
	choose(choice: Choice): void;
	confirm(): Promise<void>;
	cancelConfirm(): void;
	undo(): void;
	/** Sends the pending answer now (after "+ notitie"). */
	sendNow(): void;
	retry(): void;
	dismissFailed(): void;
	/** Shows a notice in place of the current one. */
	notify(message: string, action?: Notice["action"]): void;
	dismissNotice(): void;
	/** "+ notitie": pauses the countdown and keeps the item open for its note. */
	addNote(): void;
	/** The item whose note should take focus, once it is on screen. */
	noteFocusFor: string | null;
	noteFocused(): void;
};

const Context = createContext<AnswerQueue | null>(null);

export function AnswerQueueProvider({ children }: { children: ReactNode }) {
	const [roundDrafts] = useState<RoundDrafts>(() => new Map());
	const api = useHelmApi();
	const session = useSession();
	const messages = useMessages();
	const [pending, setPending] = useState<Pending | null>(null);
	const [failures, setFailures] = useState<Failed[]>([]);
	const [sending, setSending] = useState<string[]>([]);
	const [confirming, setConfirming] = useState<Choice | null>(null);
	const [notice, setNotice] = useState<Notice | null>(null);
	// Unique even for two notices in the same millisecond.
	const noticeId = useRef(0);
	const nextNoticeId = useCallback(() => {
		noticeId.current = Math.max(noticeId.current + 1, Date.now());
		return noticeId.current;
	}, []);
	// The "Terugdraaien niet verstuurd" notice, while it is the current one.
	const cancelledNotice = useRef<number | null>(null);
	const [notes, setNotes] = useState<Record<string, string>>({});
	const [noteSending, setNoteSendingIds] = useState<string[]>([]);
	const noteSendingRef = useRef(noteSending);
	noteSendingRef.current = noteSending;
	const [noteFocusFor, setNoteFocusFor] = useState<string | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const notesRef = useRef(notes);
	notesRef.current = notes;
	const pendingRef = useRef(pending);
	pendingRef.current = pending;
	const confirmingRef = useRef(confirming);
	confirmingRef.current = confirming;

	// The user's latest choice per item: a send whose choice was replaced
	// since then may not resurface (as a failure or a sign-in prompt).
	const choiceCount = useRef(new Map<string, number>());

	const askConfirm = useCallback((choice: Choice | null) => {
		confirmingRef.current = choice;
		setConfirming(choice);
	}, []);

	const send = useCallback(
		async (choice: Choice) => {
			const turn = choiceCount.current.get(choice.itemId) ?? 0;
			setSending((ids) => [...ids, choice.itemId]);
			setFailures((all) => all.filter((f) => f.itemId !== choice.itemId));
			try {
				if (choice.kind === "reverse") {
					const recentSignInAt = session.recentSignInAt();
					const sessionToken =
						recentSignInAt && choiceNeedsSignIn(choice)
							? await session.sessionToken()
							: undefined;
					const common = {
						answerId: choice.answerId,
						itemVersion: choice.version,
						note: choice.note,
						sessionToken,
					};
					await api.reverse(
						choice.optionId === undefined
							? { ...common, later: true }
							: {
									...common,
									optionId: choice.optionId,
									headSha: choice.headSha,
								},
					);
				} else if (choice.kind === "item") {
					const recentSignInAt = session.recentSignInAt();
					await api.answer({
						itemId: choice.itemId,
						optionId: choice.optionId,
						checkResults: choice.checkResults,
						note: notesRef.current[choice.itemId],
						recentSignInAt,
						itemVersion: choice.version,
						headSha: choice.headSha,
						sessionToken:
							recentSignInAt && needsRecentSignIn(choice.section)
								? await session.sessionToken()
								: undefined,
					});
				} else {
					await api.answerIssue({
						issueId: choice.itemId,
						action: choice.action,
					});
				}
				roundDrafts.delete(choice.itemId);
				setNotes(({ [choice.itemId]: _sent, ...rest }) => rest);
			} catch (caught) {
				if ((choiceCount.current.get(choice.itemId) ?? 0) !== turn) return;
				const code = (caught as { data?: { code?: string } })?.data?.code;
				if (code === "recentSignInRequired") {
					askConfirm(choice);
					return;
				}
				setFailures((all) => [
					...all.filter((f) => f.itemId !== choice.itemId),
					{
						...choice,
						message: errorMessage(messages, caught, messages.answering.notSent),
						retryable: !FINAL_CODES.has(code ?? ""),
					},
				]);
			} finally {
				setSending((ids) => ids.filter((id) => id !== choice.itemId));
			}
		},
		[api, session, messages, askConfirm, roundDrafts],
	);

	const commitPending = useCallback(() => {
		clearTimeout(timer.current);
		const current = pendingRef.current;
		if (!current) return;
		pendingRef.current = null;
		setPending(null);
		const { deadline: _deadline, paused: _paused, ...choice } = current;
		void send(choice);
	}, [send]);

	const start = useCallback(
		(choice: Choice) => {
			// Another answer to the same item replaces the waiting one, unsent
			// (also after "+ notitie"). An answer to another item commits the
			// earlier one now; only the newest toast shows. A reversal is never
			// sent before its 5 s pass: it is cancelled instead, and the answer
			// given on the user's behalf stays (APP-1623).
			const earlier = pendingRef.current;
			// A new reversal makes an earlier one's "not sent" notice stale.
			if (choice.kind === "reverse" && cancelledNotice.current !== null) {
				const stale = cancelledNotice.current;
				cancelledNotice.current = null;
				setNotice((current) => (current?.id === stale ? null : current));
			}
			if (earlier?.itemId === choice.itemId) {
				clearTimeout(timer.current);
				pendingRef.current = null;
			} else if (earlier?.kind === "reverse") {
				clearTimeout(timer.current);
				pendingRef.current = null;
				const id = nextNoticeId();
				cancelledNotice.current = id;
				setNotice({
					id,
					message: fmt(messages.behalf.reverseCancelled, {
						name: earlier.name,
					}),
				});
			} else {
				commitPending();
			}
			const next = { ...choice, deadline: Date.now() + UNDO_MS, paused: false };
			pendingRef.current = next;
			setPending(next);
			timer.current = setTimeout(commitPending, UNDO_MS);
		},
		[commitPending, messages, nextNoticeId],
	);

	useEffect(() => () => clearTimeout(timer.current), []);

	const failed = failures[failures.length - 1] ?? null;

	const value = useMemo<AnswerQueue>(
		() => ({
			roundDrafts,
			pending,
			failed,
			confirming,
			notice,
			isSending: (itemId) => sending.includes(itemId),
			isBusy: (itemId) =>
				pending?.itemId === itemId || sending.includes(itemId),
			note: (itemId) => notes[itemId] ?? "",
			setNote: (itemId, text) =>
				setNotes((all) => ({ ...all, [itemId]: text })),
			isNoteSending: (itemId) => noteSending.includes(itemId),
			setNoteSending: (itemId, on) => {
				const others = noteSendingRef.current.filter((id) => id !== itemId);
				noteSendingRef.current = on ? [...others, itemId] : others;
				setNoteSendingIds(noteSendingRef.current);
			},
			clearNote: (itemId, text) =>
				setNotes((all) =>
					all[itemId] === text ? { ...all, [itemId]: "" } : all,
				),
			choose(choice) {
				// Its note without an answer is still on its way: wait for it.
				if (noteSendingRef.current.includes(choice.itemId)) return;
				// A new answer to an item withdraws its waiting and failed ones at
				// once, also while the new one still asks for a sign-in.
				choiceCount.current.set(
					choice.itemId,
					(choiceCount.current.get(choice.itemId) ?? 0) + 1,
				);
				setFailures((all) => all.filter((f) => f.itemId !== choice.itemId));
				if (pendingRef.current?.itemId === choice.itemId) {
					clearTimeout(timer.current);
					pendingRef.current = null;
					setPending(null);
				}
				if (choiceNeedsSignIn(choice) && !session.recentSignInAt()) {
					askConfirm(choice);
					return;
				}
				askConfirm(null);
				start(choice);
			},
			async confirm() {
				const choice = confirmingRef.current;
				if (!choice) return;
				const ok = await session.confirmIdentity();
				// Cancelled or replaced while the sign-in ran: this result is stale.
				if (confirmingRef.current !== choice) return;
				askConfirm(null);
				if (ok) start(choice);
				else
					setNotice({
						id: nextNoticeId(),
						message: messages.answering.confirmFailed,
					});
			},
			cancelConfirm: () => askConfirm(null),
			undo() {
				clearTimeout(timer.current);
				pendingRef.current = null;
				setPending(null);
			},
			sendNow: commitPending,
			retry() {
				if (!failed?.retryable) return;
				// Its note without an answer goes first: retry once it is saved.
				if (noteSendingRef.current.includes(failed.itemId)) return;
				const { message: _message, retryable: _retryable, ...choice } = failed;
				void send(choice);
			},
			dismissFailed: () =>
				setFailures((all) => all.filter((f) => f !== failed)),
			notify(message, action) {
				setNotice({ id: nextNoticeId(), message, action });
			},
			dismissNotice: () => setNotice(null),
			addNote() {
				const current = pendingRef.current;
				if (!current) return;
				clearTimeout(timer.current);
				const next = { ...current, paused: true };
				pendingRef.current = next;
				setPending(next);
				setNoteFocusFor(current.itemId);
			},
			noteFocusFor,
			noteFocused: () => setNoteFocusFor(null),
		}),
		[
			roundDrafts,
			pending,
			failed,
			sending,
			confirming,
			notice,
			notes,
			noteSending,
			session,
			start,
			send,
			commitPending,
			askConfirm,
			messages,
			noteFocusFor,
			nextNoticeId,
		],
	);

	return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAnswerQueue(): AnswerQueue {
	const queue = useContext(Context);
	if (!queue)
		throw new Error("useAnswerQueue must be used inside AnswerQueueProvider");
	return queue;
}
