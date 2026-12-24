/**
 * Melden on the phone (APP-1834): the person picks Probleem or Verbetering
 * before Sentry's form opens, so a suggestion is not filed as a bug.
 */
import type { FeedbackKind } from "@helm/core/feedback";
import type { PhoneCatalog } from "@helm/core/messages";
import { showActionSheet } from "../ui/action-sheet";

/** Asks for the kind of report in an action sheet; null when cancelled. */
export function chooseFeedbackKind(
	text: PhoneCatalog["feedback"],
): Promise<FeedbackKind | null> {
	const kinds: FeedbackKind[] = ["problem", "improvement"];
	return new Promise((resolve) => {
		showActionSheet({
			title: text.choose,
			options: [text.problem, text.improvement, text.cancel],
			cancelIndex: kinds.length,
			onSelect: (index) => resolve(kinds[index] ?? null),
		});
	});
}
