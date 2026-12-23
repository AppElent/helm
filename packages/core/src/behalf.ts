import { REVERSE_WINDOW_MS } from "./model.ts";
import type { Answer, AnswerVia } from "./view.ts";

/** Whether an answer was given on the user's behalf: by a delegate or by default. */
export function isBehalf(via: AnswerVia | undefined): boolean {
	return via === "delegate" || via === "default";
}

/** The last moment the user can reverse this answer (choice 3A, inclusive). */
export function reversibleUntil(answer: Pick<Answer, "at">): number {
	return answer.at + REVERSE_WINDOW_MS;
}

/**
 * Whether the user can still reverse the answer now: given on their behalf,
 * not reversed already, and inside the 24 hours. The server checks again.
 */
export function canReverse(
	answer: Pick<Answer, "at" | "via" | "reversed">,
	now: number,
): boolean {
	return (
		isBehalf(answer.via) && !answer.reversed && now <= reversibleUntil(answer)
	);
}

/** Milliseconds left until a moment, never negative. */
export function msLeft(until: number, now: number): number {
	return Math.max(0, until - now);
}
