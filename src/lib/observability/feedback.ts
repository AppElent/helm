import {
	createFeedbackTagger,
	type FeedbackContext,
	feedbackFormCopy,
} from "@helm/core/feedback";
import type { Messages } from "@helm/core/messages";
import * as Sentry from "@sentry/react";

/** How long Sentry shows "thanks" after a submit (SUCCESS_MESSAGE_TIMEOUT). */
const SUCCESS_MESSAGE_MS = 5_000;

/**
 * Puts the report's kind, page and item on the feedback event only
 * (APP-1834); src/instrument.client.ts hooks it to `beforeSendFeedback`.
 */
export const feedbackTagger = createFeedbackTagger();

let current: { removeFromDom(): void } | undefined;
let formOpen = false;

/** Whether Sentry's form is open: the keyboard shortcuts stay off then. */
export function feedbackFormOpen(): boolean {
	return formOpen;
}

/** Whether Sentry's form can open: Sentry is on and the integration loaded. */
export function feedbackFormAvailable(): boolean {
	return Boolean(Sentry.getFeedback());
}

/**
 * Opens Sentry's feedback form in the reader's language
 * (docs/standards/issue-reporting.md), titled for the kind of report the
 * reader picked. Throws when the form is unavailable: Sentry is off (local
 * runs) or the integration did not load. The caller shows the localized
 * fallback.
 */
export async function openFeedbackForm(
	text: Messages["feedback"],
	context: FeedbackContext,
): Promise<void> {
	const feedback = Sentry.getFeedback();
	if (!feedback) throw new Error("Sentry feedback is not available.");
	// A dialog left after a submit (or a close we missed) never piles up.
	current?.removeFromDom();
	current = undefined;
	formOpen = false;
	const copy = feedbackFormCopy(text, context.kind);
	const form = await feedback.createForm({
		formTitle: copy.title,
		messageLabel: copy.message,
		messagePlaceholder: copy.description,
		submitButtonLabel: text.submit,
		cancelButtonLabel: text.cancel,
		addScreenshotButtonLabel: text.add,
		removeScreenshotButtonLabel: text.remove,
		successMessageText: text.success,
		isRequiredLabel: text.required,
		errorGenericText: text.error,
		errorEmptyMessageText: text.empty,
		errorTimeoutText: text.timeout,
		errorForbiddenText: text.forbidden,
		errorNoClientText: text.unavailable,
		highlightToolText: text.highlight,
		hideToolText: text.hide,
		removeHighlightText: text.removeHighlight,
		confirmButtonLabel: text.confirm,
		// The dialog stays in the DOM after it closes; drop it, so the next
		// report opens in the language of that moment.
		onFormClose: () => {
			form.removeFromDom();
			if (current !== form) return;
			current = undefined;
			formOpen = false;
			feedbackTagger.clear();
		},
		// A successful submit leaves the page unscrollable: close() restores
		// it. The success message lives in the same element, so the dialog
		// goes only after Sentry hides that message (5 s). A failed submit
		// never gets here: the form and its context stay for a retry.
		onFormSubmitted: () => {
			// Sentry calls this 5 s after the submit; by then another report
			// may be open, and its state is not this form's to clear. Sentry
			// has already closed this form, which let the page scroll again:
			// lock it for the open one (APP-2139). That form restores the
			// page itself when it closes or is submitted.
			if (current !== form) {
				if (current && formOpen) document.body.style.overflow = "hidden";
				return;
			}
			formOpen = false;
			feedbackTagger.clear();
			form.close();
			setTimeout(() => {
				if (current !== form) return;
				form.removeFromDom();
				current = undefined;
			}, SUCCESS_MESSAGE_MS);
		},
	});
	feedbackTagger.set(context);
	current = form;
	form.appendToDom();
	form.open();
	formOpen = true;
}
