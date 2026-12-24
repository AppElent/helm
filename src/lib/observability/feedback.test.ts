import { MESSAGES } from "@helm/core/messages";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { feedbackFormOpen, openFeedbackForm } from "./feedback";

type Options = { onFormClose(): void; onFormSubmitted(): void };

const sentry = vi.hoisted(() => ({ getFeedback: vi.fn() }));
vi.mock("@sentry/react", () => ({ getFeedback: sentry.getFeedback }));

/**
 * Sentry 11.12's form and its page lock, as `@sentry/feedback` builds them:
 * open() saves the page's overflow and hides it, close() and removeFromDom()
 * put the saved value back, and createForm closes the form itself before it
 * calls the caller's `onFormSubmitted`.
 */
function sentryForm(options: Options) {
	let original = "";
	const form = {
		appendToDom() {},
		open() {
			original = document.body.style.overflow;
			document.body.style.overflow = "hidden";
		},
		close() {
			document.body.style.overflow = original;
		},
		removeFromDom() {
			document.body.style.overflow = original;
		},
	};
	return {
		form,
		cancel() {
			form.close();
			options.onFormClose();
		},
		/** Sentry's timer, 5 s after a successful submit. */
		submitted() {
			form.close();
			options.onFormSubmitted();
		},
	};
}

let forms: ReturnType<typeof sentryForm>[];

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["setTimeout"] });
	document.body.style.overflow = "";
	forms = [];
	sentry.getFeedback.mockReturnValue({
		createForm: async (options: Options) => {
			const made = sentryForm(options);
			forms.push(made);
			return made.form;
		},
	});
});

afterEach(() => {
	vi.useRealTimers();
});

const open = () =>
	openFeedbackForm(MESSAGES.en.feedback, { kind: "problem", entry: "menu" });

const scrolls = () => document.body.style.overflow !== "hidden";

it("keeps the page locked behind a second form when the first one's late callback comes", async () => {
	await open();
	// Report A is sent and shows its thanks; report B opens within 5 s.
	await open();
	expect(scrolls()).toBe(false);
	forms[0]?.submitted();
	expect(scrolls()).toBe(false);
	expect(feedbackFormOpen()).toBe(true);
	// The last form going lets the page scroll again.
	forms[1]?.cancel();
	expect(scrolls()).toBe(true);
});

it("lets the page scroll once the second form is submitted", async () => {
	await open();
	await open();
	forms[0]?.submitted();
	forms[1]?.submitted();
	expect(scrolls()).toBe(true);
	vi.runAllTimers();
	expect(scrolls()).toBe(true);
});

it("leaves the page scrolling when the second form closed before the late callback", async () => {
	await open();
	await open();
	forms[1]?.cancel();
	forms[0]?.submitted();
	expect(scrolls()).toBe(true);
});

it("leaves the page scrolling when the second form fails to open", async () => {
	await open();
	sentry.getFeedback.mockReturnValueOnce({
		createForm: () => Promise.reject(new Error("Unavailable")),
	});
	await expect(open()).rejects.toThrow("Unavailable");
	expect(feedbackFormOpen()).toBe(false);
	forms[0]?.submitted();
	expect(scrolls()).toBe(true);
});
