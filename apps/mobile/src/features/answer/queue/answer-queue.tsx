import { isConfirmationRecent } from "@helm/core/devices";
import { serverErrorCode } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import { itemName } from "@helm/core/issue-refs";
import type { Answer, Item } from "@helm/core/items";
import { askedHeadSha } from "@helm/core/phone-inbox";
import { needsConfirmationSection } from "@helm/core/sections";
import type { RoundDrafts } from "@helm/core/test-checks";
import { allOk, type CheckResult } from "@helm/core/test-checks";
import * as Haptics from "expo-haptics";
import { useNetworkState } from "expo-network";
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
import { Alert, AppState } from "react-native";
import { useHelmActions } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import {
	confirmAnswer,
	forgetConfirmation,
} from "../../devices/identity/device-identity";
import {
	commitAll,
	confirmationStale,
	droppedOnCommit,
	isDue,
	type QueuedAnswer,
	queueAnswer,
	queueReverse,
	type ReversePick,
	resume,
	reverseInput,
	UNDO_MS,
	withNote,
} from "./answer-queue-state";
import { AnswerToast } from "./answer-toast";

type AnswerQueue = {
	roundDrafts: RoundDrafts;
	/** Starts the answering flow. Resolves false when Face ID was cancelled. */
	submit(
		item: Item,
		optionIndex: number,
		note?: string,
		checkResults?: CheckResult[],
	): Promise<boolean>;
	/**
	 * Reverses an answer on the user's behalf (N4/N5): Face ID first for a
	 * merge or release choice, then the 5 s undo toast, then `reverse`.
	 * Resolves false when Face ID was cancelled.
	 */
	reverse(
		answer: Answer,
		pick: ReversePick,
		note: string | undefined,
		agent: string,
	): Promise<boolean>;
	/** The queued answer for an item (its row dims), if any. */
	pendingFor(itemId: string): QueuedAnswer | undefined;
	/** A note draft kept after a failed send. */
	draftFor(itemId: string): string | undefined;
	/** Drops the kept draft once it went out as a note without an answer (APP-1833). */
	clearDraft(itemId: string, text: string): void;
	/**
	 * The last note sent on its own per item, numbered: a screen opened while
	 * it was on its way clears its field when that field still holds it.
	 */
	sentNoteFor(itemId: string): { text: string; seq: number } | undefined;
	/** Keeps a note that failed to send as the draft: the newest attempt wins. */
	keepDraft(itemId: string, text: string): void;
	/**
	 * A note without an answer is on its way (APP-1833). Kept here, not on the
	 * screen, so it survives going back and reopening the item: no answer to
	 * the item starts meanwhile, and the note cannot be sent twice.
	 */
	isNoteSending(itemId: string): boolean;
	setNoteSending(itemId: string, sending: boolean): void;
};

const Context = createContext<AnswerQueue | null>(null);

export function useAnswerQueue(): AnswerQueue {
	const value = useContext(Context);
	if (!value)
		throw new Error("useAnswerQueue must be used within AnswerQueueProvider");
	return value;
}

let sequence = 0;

/** Refusals a retry cannot fix: the reversal is dropped and the reason shown. */
const FINAL_REVERSE_ERRORS = new Set([
	"reverseClosed",
	"itemChanged",
	"invalidOption",
	"headMoved",
	"notFound",
	// Per-account limits: waiting does not lift them, and a retry is refused again.
	"reopenLimit",
	"openItemsLimit",
]);

/**
 * The answering flow (helm_final.md "Answering flow"): Face ID first for merge
 * and release, then a 5-second undo toast, then the write. Only the newest
 * toast shows; an earlier answer commits when a new one replaces it. Offline,
 * answers wait here until the phone is back online.
 */
export function AnswerQueueProvider({ children }: { children: ReactNode }) {
	const [roundDrafts] = useState<RoundDrafts>(() => new Map());
	const t = useMessages();
	const actions = useHelmActions();
	const network = useNetworkState();
	const online = network.isConnected !== false;
	const [queue, setQueue] = useState<QueuedAnswer[]>([]);
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const [noteSending, setNoteSendingIds] = useState<string[]>([]);
	const [sentNotes, setSentNotes] = useState<
		Record<string, { text: string; seq: number }>
	>({});
	const sentSeq = useRef(0);
	const noteSendingRef = useRef(noteSending);
	noteSendingRef.current = noteSending;
	const lastConfirmedAt = useRef<number | null>(null);
	// The queue's source of truth: every change goes through `mutate`, which
	// writes it at once, so the tick and AppState never act on a queue React
	// has not rendered yet (an undo, a drop, a commit). State only renders it.
	const queueRef = useRef(queue);
	const mutate = useCallback(
		(change: (current: QueuedAnswer[]) => QueuedAnswer[]) => {
			const next = change(queueRef.current);
			queueRef.current = next;
			setQueue(next);
		},
		[],
	);
	const onlineRef = useRef(online);
	onlineRef.current = online;
	/** Keys being sent: the tick and the background commit never send one twice. */
	const inFlight = useRef(new Set<string>());

	const update = useCallback(
		(key: string, patch: (entry: QueuedAnswer) => QueuedAnswer | null) =>
			mutate((current) =>
				current.flatMap((entry) => {
					if (entry.key !== key) return [entry];
					const next = patch(entry);
					return next ? [next] : [];
				}),
			),
		[mutate],
	);

	/**
	 * Reversals dropped before their 5 s ran out (APP-1623): the typed note
	 * comes back as the draft, as after undo, and a notice says why.
	 */
	const dropReversals = useCallback(
		(dropped: QueuedAnswer[], why: "replaced" | "left") => {
			for (const entry of dropped) {
				const { itemId, note } = entry.input;
				setDrafts(({ [itemId]: _, ...rest }) =>
					note ? { ...rest, [itemId]: note } : rest,
				);
				Alert.alert(
					fmt(
						why === "left" ? t.behalf.reverseLeft : t.behalf.reverseCancelled,
						{ name: itemName(entry.subject, t.issueRefs) },
					),
				);
			}
		},
		[t],
	);

	/**
	 * Queues a new answer or reversal; only the newest toast shows. Another
	 * entry for the same item is replaced; an earlier answer in its window
	 * commits now, and an earlier reversal in its window is dropped. `now` is
	 * read at the tap.
	 */
	const enqueue = useCallback(
		(entry: QueuedAnswer, now: number) => {
			const others = queueRef.current.filter(
				(queued) => queued.input.itemId !== entry.input.itemId,
			);
			dropReversals(droppedOnCommit(others, now), "replaced");
			mutate(() => [...commitAll(others, now), entry]);
			void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
		},
		[mutate, dropReversals],
	);

	/**
	 * Signs a merge or release answer. Inside the server's Face ID window
	 * (from the last signature it accepted) the earlier Face ID signs again;
	 * otherwise iOS asks. Null when cancelled or unavailable.
	 */
	const sign = useCallback(
		async (entry: Pick<QueuedAnswer, "input" | "choice" | "subject">) => {
			const { itemId, choiceIndex, headSha, itemVersion } = entry.input;
			const ask = (reuse: boolean) =>
				confirmAnswer(
					{ itemId, choiceIndex, headSha, itemVersion },
					fmt(t.answer.confirmReason, {
						option: entry.choice,
						id: itemName(entry.subject, t.issueRefs),
					}),
					reuse,
				).catch(() => ({ type: "unavailable" as const }));
			const reuse = isConfirmationRecent(lastConfirmedAt.current, Date.now());
			let result = await ask(reuse);
			// iOS can end the earlier Face ID (device locked): ask again.
			if (reuse && result.type === "unavailable") result = await ask(false);
			if (result.type === "cancelled") return null;
			if (result.type === "unavailable") {
				Alert.alert(t.answer.confirmUnavailable);
				return null;
			}
			return result.confirmation;
		},
		[t],
	);

	const deliver = useCallback(
		async (first: QueuedAnswer) => {
			// What the user typed outlives a send that did not go through.
			const keepNote = (entry: QueuedAnswer) => {
				if (entry.input.note) {
					setDrafts((current) => ({
						...current,
						[entry.input.itemId]: entry.input.note ?? "",
					}));
				}
			};
			const fail = (entry: QueuedAnswer) => {
				update(entry.key, (current) => ({ ...current, phase: "failed" }));
				keepNote(entry);
			};
			// The server would refuse it without a fresh Face ID: let Opnieuw sign again.
			if (confirmationStale(first, Date.now(), lastConfirmedAt.current)) {
				fail(first);
				return;
			}
			update(first.key, (current) => ({ ...current, phase: "sending" }));
			// Stays "sending" through a Face ID retry, so leaving the app meanwhile
			// neither commits nor drops it.
			let entry: QueuedAnswer = { ...first, phase: "sending" };
			for (let attempt = 0; ; attempt++) {
				try {
					const { reverse } = entry;
					if (reverse)
						await actions.reverse(reverseInput({ ...entry, reverse }));
					else await actions.answer(entry.input);
					roundDrafts.delete(entry.input.itemId);
					break;
				} catch (error) {
					// The server's window ran out (or it never saw this phone's
					// signature): sign again with Face ID and send once more.
					const code = serverErrorCode(error);
					if (entry.reverse && code && FINAL_REVERSE_ERRORS.has(code)) {
						update(entry.key, () => null);
						keepNote(entry);
						Alert.alert(t.serverErrors[code as keyof typeof t.serverErrors]);
						return;
					}
					if (
						attempt > 0 ||
						!entry.confirms ||
						code !== "recentSignInRequired" ||
						// Face ID cannot show in the background: Opnieuw signs on return.
						AppState.currentState !== "active"
					) {
						// The server has no key for this phone: only a new sign-in stores one.
						if (code === "deviceUnknown")
							Alert.alert(t.serverErrors.deviceUnknown);
						fail(entry);
						return;
					}
					lastConfirmedAt.current = null;
					forgetConfirmation();
					const signed = await sign(entry);
					if (!signed) {
						fail(entry);
						return;
					}
					const next = {
						...entry,
						input: { ...entry.input, confirmation: signed },
					};
					entry = next;
					update(next.key, () => next);
				}
			}
			update(entry.key, () => null);
			setDrafts(({ [entry.input.itemId]: _, ...rest }) => rest);
			// The server accepted this signature; its window now runs from here.
			const signedAt = entry.input.confirmation?.signedAt;
			if (signedAt !== undefined) {
				lastConfirmedAt.current = Math.max(
					lastConfirmedAt.current ?? 0,
					signedAt,
				);
			}
			void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		},
		[actions, sign, update, t, roundDrafts],
	);

	const send = useCallback(
		async (entry: QueuedAnswer) => {
			if (inFlight.current.has(entry.key)) return;
			inFlight.current.add(entry.key);
			try {
				await deliver(entry);
			} finally {
				inFlight.current.delete(entry.key);
			}
		},
		[deliver],
	);

	// Leaving the app: send every answer in its undo window now. iOS pauses
	// timers in the background, so the send starts here, not from the tick.
	// Closing the app from the switcher passes through background too.
	// `inactive` alone (Control Center, Face ID) keeps the window running.
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (next) => {
			if (next !== "background") return;
			const now = Date.now();
			dropReversals(droppedOnCommit(queueRef.current, now), "left");
			mutate((current) => commitAll(current, now));
			for (const entry of queueRef.current) {
				if (isDue(entry, now, onlineRef.current)) void send(entry);
			}
		});
		return () => subscription.remove();
	}, [send, mutate, dropReversals]);

	// Commit what is due: once a second, and right away when back online.
	useEffect(() => {
		const tick = () => {
			const now = Date.now();
			for (const entry of queueRef.current) {
				if (isDue(entry, now, online)) void send(entry);
			}
		};
		tick();
		const timer = setInterval(tick, 250);
		return () => clearInterval(timer);
	}, [online, send]);

	const busy = useRef(new Set<string>());

	const submit = useCallback(
		async (
			item: Item,
			optionIndex: number,
			note?: string,
			checkResults?: CheckResult[],
		) => {
			const option = item.options[optionIndex];
			if (!option || (item.checks && !checkResults && optionIndex !== 0))
				return false;
			// One answer per item: a swipe or second tap while one is queued or signing does nothing.
			const queued = queueRef.current.some(
				(entry) => entry.input.itemId === item.id && entry.phase !== "failed",
			);
			if (
				queued ||
				busy.current.has(item.id) ||
				// Its note without an answer is still on its way: wait for it.
				noteSendingRef.current.includes(item.id)
			)
				return false;
			busy.current.add(item.id);
			try {
				let confirmation: QueuedAnswer["input"]["confirmation"];
				if (needsConfirmationSection(item.section)) {
					const signed = await sign({
						input: {
							itemId: item.id,
							choiceIndex: optionIndex,
							itemVersion: item.version,
							headSha: askedHeadSha(item),
						},
						choice: option.label,
						subject: item,
					});
					if (!signed) return false;
					confirmation = signed;
				}
				sequence += 1;
				const entry = queueAnswer(
					item,
					optionIndex,
					note,
					Date.now(),
					`q${sequence}`,
					confirmation,
				);
				if (item.checks)
					entry.input.checkResults =
						checkResults ??
						(optionIndex === 0 ? allOk(item.checks) : undefined);
				enqueue(entry, Date.now());
				return true;
			} finally {
				busy.current.delete(item.id);
			}
		},
		[sign, enqueue],
	);

	const reverse = useCallback(
		async (
			answer: Answer,
			pick: ReversePick,
			note: string | undefined,
			agent: string,
		) => {
			const option = pick === "later" ? undefined : answer.item.options?.[pick];
			if (pick !== "later" && !option) return false;
			const queued = queueRef.current.some(
				(entry) =>
					entry.input.itemId === answer.itemId && entry.phase !== "failed",
			);
			if (queued || busy.current.has(answer.itemId)) return false;
			busy.current.add(answer.itemId);
			try {
				sequence += 1;
				let entry = queueReverse(
					answer,
					pick,
					note,
					agent,
					Date.now(),
					`q${sequence}`,
				);
				if (entry.confirms) {
					const signed = await sign(entry);
					if (!signed) return false;
					entry = {
						...entry,
						input: { ...entry.input, confirmation: signed },
						// The undo window starts after Face ID.
						deadline: Date.now() + UNDO_MS,
					};
				}
				enqueue(entry, Date.now());
				return true;
			} finally {
				busy.current.delete(answer.itemId);
			}
		},
		[sign, enqueue],
	);

	const current = queue.at(-1);

	// The toast names the entry; its phase comes from the queue itself, which
	// may be ahead of this render (the tick started sending it).
	const undo = useCallback(
		(key: string) => {
			const entry = queueRef.current.find((queued) => queued.key === key);
			if (entry?.phase !== "undo" && entry?.phase !== "failed") return;
			update(entry.key, () => null);
			// The note as queued comes back when the item is opened again (empty clears it).
			const { itemId, note } = entry.input;
			setDrafts(({ [itemId]: _, ...rest }) =>
				note ? { ...rest, [itemId]: note } : rest,
			);
		},
		[update],
	);

	const retry = useCallback(async () => {
		if (current?.phase !== "failed") return;
		const itemId = current.input.itemId;
		// Same per-item lock as submit, held through Face ID, and its note
		// without an answer goes first.
		if (busy.current.has(itemId) || noteSendingRef.current.includes(itemId))
			return;
		busy.current.add(itemId);
		try {
			let entry = current;
			if (confirmationStale(entry, Date.now(), lastConfirmedAt.current)) {
				const signed = await sign(entry);
				if (!signed) return;
				entry = { ...entry, input: { ...entry.input, confirmation: signed } };
				const next = entry;
				update(next.key, () => next);
			}
			await send(entry);
		} finally {
			busy.current.delete(itemId);
		}
	}, [current, send, sign, update]);

	const editNote = useCallback(() => {
		if (current?.phase !== "undo") return;
		const left = current.deadline - Date.now();
		update(current.key, (entry) => ({ ...entry, paused: true }));
		Alert.prompt(
			t.answer.noteTitle,
			undefined,
			[
				{
					text: t.answer.noteCancel,
					style: "cancel",
					onPress: () =>
						update(current.key, (entry) =>
							entry.phase === "undo" ? resume(entry, Date.now(), left) : entry,
						),
				},
				{
					text: t.answer.noteSave,
					onPress: (value?: string) =>
						update(current.key, (entry) =>
							// Sent while the prompt was open (the app went to the background).
							entry.phase === "undo"
								? resume(withNote(entry, value ?? ""), Date.now(), left)
								: entry,
						),
				},
			],
			"plain-text",
			current.input.note ?? "",
		);
	}, [current, t, update]);

	const value = useMemo<AnswerQueue>(
		() => ({
			roundDrafts,
			submit,
			reverse,
			pendingFor: (itemId) =>
				queue.find(
					(entry) => entry.input.itemId === itemId && entry.phase !== "failed",
				),
			draftFor: (itemId) => drafts[itemId],
			sentNoteFor: (itemId) => sentNotes[itemId],
			clearDraft: (itemId, text) => {
				sentSeq.current += 1;
				const seq = sentSeq.current;
				setSentNotes((current) => ({ ...current, [itemId]: { text, seq } }));
				setDrafts((current) => {
					if (current[itemId] !== text) return current;
					const { [itemId]: _, ...rest } = current;
					return rest;
				});
				// A failed answer keeps its note for a retry: once that text went
				// out as a note on its own, the retry must not send it again.
				// Through `mutate`, so a later commit from the ref keeps it gone.
				mutate((current) =>
					current.map((entry) =>
						entry.input.itemId === itemId &&
						entry.phase === "failed" &&
						entry.input.note === text.trim()
							? withNote(entry, "")
							: entry,
					),
				);
			},
			keepDraft: (itemId, text) =>
				setDrafts((current) => ({ ...current, [itemId]: text })),
			isNoteSending: (itemId) => noteSending.includes(itemId),
			setNoteSending: (itemId, on) => {
				const others = noteSendingRef.current.filter((id) => id !== itemId);
				noteSendingRef.current = on ? [...others, itemId] : others;
				setNoteSendingIds(noteSendingRef.current);
			},
		}),
		[
			submit,
			reverse,
			mutate,
			queue,
			drafts,
			noteSending,
			sentNotes,
			roundDrafts,
		],
	);

	return (
		<Context.Provider value={value}>
			{children}
			{current ? (
				<AnswerToast
					entry={current}
					onUndo={() => undo(current.key)}
					onRetry={() => void retry()}
					onNote={editNote}
				/>
			) : null}
		</Context.Provider>
	);
}
