import {
	CONFIRMATION_MAX_SKEW_MS,
	isConfirmationRecent,
} from "@helm/core/devices";
import type { AnswerInput, Item } from "@helm/core/items";
import { askedHeadSha } from "@helm/core/phone-inbox";
import { needsConfirmationSection } from "@helm/core/sections";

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
};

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
 */
export function commitAll(queue: QueuedAnswer[]): QueuedAnswer[] {
	return queue.map((entry) =>
		entry.phase === "undo" ? { ...entry, deadline: 0, paused: false } : entry,
	);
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
