import {
	CONFIRMATION_MAX_SKEW_MS,
	isConfirmationRecent,
} from "@helm/core/devices";
import type { Answer, AnswerInput, Item } from "@helm/core/items";
import { askedHeadSha } from "@helm/core/phone-inbox";
import { needsConfirmationSection } from "@helm/core/sections";
import type { ReverseInput } from "../../../data/helm-data";

/** The undo window of the answering flow (helm_final.md, step 4). */
export const UNDO_MS = 5_000;

export type QueuedAnswer = {
	key: string;
	input: AnswerInput;
	/** The option label, for the toast and the item's dimmed row. */
	choice: string;
	/** What the toast names the item by: its issues, else its title (APP-2003). */
	subject: Pick<Item, "title" | "refs">;
	/** Merge and release: the server needs a recent Face ID confirmation. */
	confirms: boolean;
	/** Commits when this passes, and the phone is online. */
	deadline: number;
	/** Paused while the note prompt is open. */
	paused: boolean;
	phase: "undo" | "sending" | "failed";
	/**
	 * Set when this reverses an answer on the user's behalf (APP-1623, N5):
	 * the answer it replaces, who gets the new one, and "Later beslissen".
	 */
	reverse?: { answerId: string; agent: string; later: boolean };
};

/** "Later beslissen" in the reverse sheet, next to the option indexes. */
export type ReversePick = number | "later";

/**
 * Queues a reversal with the same 5-second undo as an answer. Only after
 * that does `answers.reverse` run; a merge or release choice is signed first.
 */
export function queueReverse(
	answer: Pick<Answer, "id" | "itemId" | "item">,
	pick: ReversePick,
	note: string | undefined,
	agent: string,
	now: number,
	key: string,
	confirmation?: AnswerInput["confirmation"],
): QueuedAnswer {
	const later = pick === "later";
	const option = later ? undefined : answer.item.options?.[pick];
	if (!later && !option)
		throw new Error(`Item ${answer.itemId} has no option ${pick}.`);
	return {
		key,
		input: {
			itemId: answer.itemId,
			choiceIndex: later ? -1 : pick,
			itemVersion: answer.item.version ?? 0,
			// "Later beslissen" creates no answer, so it carries no note.
			note: !later && note?.trim() ? note.trim() : undefined,
			headSha: later
				? undefined
				: answer.item.refs.find((ref) => ref.kind === "pr" && ref.headSha)
						?.headSha,
			confirmation,
		},
		choice: option?.label ?? answer.item.title,
		subject: { title: answer.item.title, refs: answer.item.refs },
		confirms: !later && needsConfirmationSection(answer.item.section),
		deadline: now + UNDO_MS,
		paused: false,
		phase: "undo",
		reverse: { answerId: answer.id, agent, later },
	};
}

/** What `reverse` sends for a queued reversal. */
export function reverseInput(
	entry: QueuedAnswer & { reverse: NonNullable<QueuedAnswer["reverse"]> },
): ReverseInput {
	const { itemId, itemVersion, note, headSha, confirmation, choiceIndex } =
		entry.input;
	const base = { answerId: entry.reverse.answerId, itemId, itemVersion, note };
	return entry.reverse.later
		? { ...base, later: true }
		: { ...base, choiceIndex, headSha, confirmation };
}

export function queueAnswer(
	item: Item,
	optionIndex: number,
	note: string | undefined,
	now: number,
	key: string,
	confirmation?: AnswerInput["confirmation"],
): QueuedAnswer {
	const option = item.options[optionIndex];
	if (!option) throw new Error(`Item ${item.id} has no option ${optionIndex}.`);
	return {
		key,
		input: {
			itemId: item.id,
			choiceIndex: optionIndex,
			itemVersion: item.version,
			note: note?.trim() ? note.trim() : undefined,
			headSha: askedHeadSha(item),
			confirmation,
		},
		choice: option.label,
		subject: { title: item.title, refs: item.refs },
		confirms: needsConfirmationSection(item.section),
		deadline: now + UNDO_MS,
		paused: false,
		phase: "undo",
	};
}

export function isDue(
	entry: QueuedAnswer,
	now: number,
	online: boolean,
): boolean {
	return (
		entry.phase === "undo" && !entry.paused && online && now >= entry.deadline
	);
}

/**
 * Makes every answer in its undo window due now, including one paused by the
 * note prompt: the app is leaving the foreground, where iOS pauses timers.
 * A reversal is never sent before its 5 s pass: one still in its window is
 * dropped instead, and the answer given on the user's behalf stays
 * (APP-1623). One whose window ended (waiting to go online) stays due.
 */
export function commitAll(queue: QueuedAnswer[], now: number): QueuedAnswer[] {
	return queue.flatMap((entry) => {
		if (entry.phase !== "undo") return [entry];
		if (entry.reverse && (entry.paused || now < entry.deadline)) return [];
		return [{ ...entry, deadline: 0, paused: false }];
	});
}

/** The reversals `commitAll` drops: still in their 5 s window, or paused. */
export function droppedOnCommit(
	queue: QueuedAnswer[],
	now: number,
): QueuedAnswer[] {
	return queue.filter((entry) => commitAll([entry], now).length === 0);
}

/** Seconds left on the toast's countdown, rounded up. */
export function secondsLeft(entry: QueuedAnswer, now: number): number {
	return Math.max(0, Math.ceil((entry.deadline - now) / 1000));
}

export function withNote(entry: QueuedAnswer, note: string): QueuedAnswer {
	const trimmed = note.trim();
	return { ...entry, input: { ...entry.input, note: trimmed || undefined } };
}

/** Resume after the note prompt with the time that was left, at least 2 s. */
export function resume(
	entry: QueuedAnswer,
	now: number,
	leftMs: number,
): QueuedAnswer {
	return { ...entry, paused: false, deadline: now + Math.max(leftMs, 2_000) };
}

/**
 * Whether a merge or release answer must be signed again before it goes out.
 * Every one carries a signature. The server takes it while it is fresh (within
 * its clock skew), or while the Face ID window that started at the last
 * signature it accepted still runs (`devices.confirmedAt`); otherwise it
 * answers `recentSignInRequired`, and the phone signs again.
 */
export function confirmationStale(
	entry: QueuedAnswer,
	now: number,
	lastConfirmedAt: number | null,
): boolean {
	if (!entry.confirms) return false;
	const signedAt = entry.input.confirmation?.signedAt;
	if (signedAt === undefined) return true;
	if (now - signedAt <= CONFIRMATION_MAX_SKEW_MS) return false;
	return !(
		isConfirmationRecent(lastConfirmedAt, now) &&
		lastConfirmedAt !== null &&
		signedAt >= lastConfirmedAt - CONFIRMATION_MAX_SKEW_MS
	);
}
