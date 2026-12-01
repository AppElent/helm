import type { Messages } from "@helm/core/messages";
import * as Sentry from "@sentry/react";

/**
 * Opens Sentry's feedback form in the reader's language
 * (docs/standards/issue-reporting.md). Throws when the form is unavailable:
 * Sentry is off (local runs) or the integration did not load. The caller
 * shows the localized fallback.
 */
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
	});
	current = form;
	form.appendToDom();
	form.open();
}
