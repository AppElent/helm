import type { Messages } from "@helm/core/messages";
import * as Sentry from "@sentry/react";

/**
 * Opens Sentry's feedback form in the reader's language
 * (docs/standards/issue-reporting.md). Throws when the form is unavailable:
 * Sentry is off (local runs) or the integration did not load. The caller
 * shows the localized fallback.
 */
/** How long Sentry shows "thanks" after a submit (SUCCESS_MESSAGE_TIMEOUT). */
const SUCCESS_MESSAGE_MS = 5_000;

let current: { removeFromDom(): void } | undefined;

export async function openFeedbackForm(
	text: Messages["feedback"],
): Promise<void> {
	const feedback = Sentry.getFeedback();
	if (!feedback) throw new Error("Sentry feedback is not available.");
	// A dialog left after a submit (or a close we missed) never piles up.
	current?.removeFromDom();
	current = undefined;
	const form = await feedback.createForm({
		formTitle: text.report,
		messageLabel: text.message,
		messagePlaceholder: text.description,
		submitButtonLabel: text.submit,
		cancelButtonLabel: text.cancel,
		addScreenshotButtonLabel: text.add,
		removeScreenshotButtonLabel: text.remove,
		successMessageText: text.success,
		isRequiredLabel: text.required,
		errorGenericText: text.error,
		// The dialog stays in the DOM after it closes; drop it, so the next
		// report opens in the language of that moment.
		onFormClose: () => form.removeFromDom(),
		// A successful submit leaves the page unscrollable: close() restores
		// it. The success message lives in the same element, so the dialog
		// goes only after Sentry hides that message (5 s).
		onFormSubmitted: () => {
			form.close();
			setTimeout(() => {
				if (current !== form) return;
				form.removeFromDom();
				current = undefined;
			}, SUCCESS_MESSAGE_MS);
		},
	});
	current = form;
	form.appendToDom();
	form.open();
}
