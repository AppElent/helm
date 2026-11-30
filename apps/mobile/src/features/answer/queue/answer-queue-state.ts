import { CONFIRMATION_MAX_SKEW_MS } from "@helm/core/devices";
import { askedHeadSha } from "@helm/core/inbox";
import type { AnswerInput, Item } from "@helm/core/items";

/** The undo window of the answering flow (helm_final.md, step 4). */
export const UNDO_MS = 5_000;

export type QueuedAnswer = {
	key: string;
	input: AnswerInput;
	/** The option label, for the toast and the item's dimmed row. */
	choice: string;
	displayId: string;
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
			choice: option.label,
			note: note?.trim() ? note.trim() : undefined,
			headSha: askedHeadSha(item),
			confirmation,
		},
		choice: option.label,
		displayId: item.displayId,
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
 * Whether the entry's Face ID signature is too old for the server to accept
 * (it waited offline, or failed and waited for a retry): sign again first.
 */
export function confirmationStale(entry: QueuedAnswer, now: number): boolean {
	const signedAt = entry.input.confirmation?.signedAt;
	return signedAt !== undefined && now - signedAt > CONFIRMATION_MAX_SKEW_MS;
}
