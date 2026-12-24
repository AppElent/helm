import { SUPPORTED_LOCALES } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import {
	feedbackFormOpen,
	feedbackTagger,
	openFeedbackForm,
} from "../../lib/observability/feedback";
import { useReport } from "./ReportDialog";

const sentry = vi.hoisted(() => ({
	getFeedback: vi.fn(),
	createForm: vi.fn(),
	appendToDom: vi.fn(),
	open: vi.fn(),
}));
const router = vi.hoisted(() => ({ pathname: "/", routeId: "/_app/" }));

vi.mock("@sentry/react", () => ({ getFeedback: sentry.getFeedback }));
vi.mock("@tanstack/react-router", () => ({
	useRouterState: ({
		select,
	}: {
		select: (state: { location: { pathname: string } }) => unknown;
	}) => select({ location: { pathname: router.pathname } }),
	useMatches: ({
		select,
	}: {
		select: (matches: { routeId: string }[]) => unknown;
	}) => select([{ routeId: "__root__" }, { routeId: router.routeId }]),
}));

beforeEach(() => {
	vi.clearAllMocks();
	feedbackTagger.clear();
	router.pathname = "/";
	router.routeId = "/_app/";
	sentry.createForm.mockResolvedValue({
		appendToDom: sentry.appendToDom,
		open: sentry.open,
		close: vi.fn(),
		removeFromDom: vi.fn(),
	});
	sentry.getFeedback.mockReturnValue({ createForm: sentry.createForm });
});

function Entry({ beforeForm }: { beforeForm?: () => void }) {
	const report = useReport("menu", beforeForm);
	return (
		<>
			<button type="button" onClick={report.start}>
				Melden
			</button>
			{report.dialog}
		</>
	);
}

function renderEntry(beforeForm?: () => void) {
	return render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<Entry beforeForm={beforeForm} />
		</LocaleProvider>,
	);
}

/** What a feedback event sent now would carry. */
function nextTags() {
	const event: { tags?: Record<string, unknown> } = {};
	feedbackTagger.tag(event);
	return event.tags;
}

it("asks Probleem or Verbetering before the form opens", async () => {
	renderEntry();
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	expect(screen.getByText("Wat wil je melden?")).toBeInTheDocument();
	expect(sentry.createForm).not.toHaveBeenCalled();

	fireEvent.click(
		screen.getByRole("button", { name: /^Probleem/, hidden: true }),
	);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	expect(sentry.createForm.mock.calls[0]?.[0]).toMatchObject({
		formTitle: "Probleem melden",
		messageLabel: "Wat ging er mis?",
	});
	expect(nextTags()).toEqual({
		feedback_kind: "problem",
		feedback_entry: "menu",
		route: "/",
	});
});

it("sends an improvement from an item page with the item and the route", async () => {
	router.pathname = "/i/it_42";
	router.routeId = "/_app/i/$itemId";
	renderEntry();
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Verbetering/, hidden: true }),
	);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	expect(sentry.createForm.mock.calls[0]?.[0]).toMatchObject({
		formTitle: "Verbetering voorstellen",
		messageLabel: "Wat kan er beter?",
	});
	expect(nextTags()).toEqual({
		feedback_kind: "improvement",
		feedback_entry: "menu",
		route: "/i/$itemId",
		item_id: "it_42",
	});
});

it("never tags an email typed into the address bar", async () => {
	router.pathname = "/i/alice%40example.com";
	router.routeId = "/_app/i/$itemId";
	renderEntry();
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Probleem/, hidden: true }),
	);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	expect(nextTags()).toEqual({
		feedback_kind: "problem",
		feedback_entry: "menu",
		route: "/i/$itemId",
	});
});

it("keeps the tags for a retry, and drops them once sent", async () => {
	vi.useFakeTimers({ toFake: ["setTimeout"] });
	try {
		renderEntry();
		fireEvent.click(screen.getByRole("button", { name: "Melden" }));
		fireEvent.click(
			screen.getByRole("button", { name: /^Verbetering/, hidden: true }),
		);
		await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
		expect(feedbackFormOpen()).toBe(true);
		// A failed submit calls nothing: the retry still carries the kind.
		expect(nextTags()).toMatchObject({ feedback_kind: "improvement" });
		expect(nextTags()).toMatchObject({ feedback_kind: "improvement" });
		sentry.createForm.mock.calls[0]?.[0].onFormSubmitted();
		expect(nextTags()).toBeUndefined();
		expect(feedbackFormOpen()).toBe(false);
	} finally {
		vi.useRealTimers();
	}
});

it("a late callback from the last report never clears the next one", async () => {
	sentry.createForm.mockImplementation(async () => ({
		appendToDom: sentry.appendToDom,
		open: sentry.open,
		close: vi.fn(),
		removeFromDom: vi.fn(),
	}));
	renderEntry();
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Probleem/, hidden: true }),
	);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalledTimes(1));
	// Report A is sent; report B opens while A still shows its thanks.
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Verbetering/, hidden: true }),
	);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalledTimes(2));
	sentry.createForm.mock.calls[0]?.[0].onFormSubmitted();
	sentry.createForm.mock.calls[0]?.[0].onFormClose();
	expect(feedbackFormOpen()).toBe(true);
	expect(nextTags()).toMatchObject({ feedback_kind: "improvement" });
});

it("closes the phone menu before the form opens over the page", async () => {
	const closeMenu = vi.fn();
	renderEntry(closeMenu);
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	expect(closeMenu).not.toHaveBeenCalled();
	fireEvent.click(
		screen.getByRole("button", { name: /^Probleem/, hidden: true }),
	);
	expect(closeMenu).toHaveBeenCalledTimes(1);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	expect(closeMenu.mock.invocationCallOrder[0]).toBeLessThan(
		sentry.open.mock.invocationCallOrder[0] ?? 0,
	);
});

it("drops the choice when the form closes without sending", async () => {
	renderEntry();
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Verbetering/, hidden: true }),
	);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	sentry.createForm.mock.calls[0]?.[0].onFormClose();
	expect(nextTags()).toBeUndefined();
	expect(feedbackFormOpen()).toBe(false);
});

it("keeps the screenshot button, without name or email", async () => {
	renderEntry();
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Probleem/, hidden: true }),
	);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	const options = sentry.createForm.mock.calls[0]?.[0];
	expect(options).toMatchObject({
		addScreenshotButtonLabel: "Screenshot toevoegen",
	});
	expect(options).not.toHaveProperty("nameLabel");
	expect(options).not.toHaveProperty("emailLabel");
});

it("shows the fallback when Sentry feedback is off", async () => {
	sentry.getFeedback.mockReturnValue(undefined);
	renderEntry();
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Probleem/, hidden: true }),
	);
	expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
		"Melden kan hier niet.",
	);
	expect(nextTags()).toBeUndefined();
});

it("shows the fallback when opening the form fails", async () => {
	sentry.createForm.mockRejectedValue(new Error("Unavailable"));
	renderEntry();
	fireEvent.click(screen.getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Probleem/, hidden: true }),
	);
	expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
		"Melden kan hier niet.",
	);
});

it("puts the screenshot editor's tools in Dutch", async () => {
	await openFeedbackForm(MESSAGES.nl.feedback, {
		kind: "problem",
		entry: "menu",
	});
	expect(sentry.createForm.mock.calls[0]?.[0]).toMatchObject({
		highlightToolText: "Markeren",
		hideToolText: "Verbergen",
		removeHighlightText: "Verwijderen",
		confirmButtonLabel: "Bevestigen",
	});
});

it.each(SUPPORTED_LOCALES)(
	"takes every label and message of the form from Helm's %s text",
	async (locale) => {
		const text = MESSAGES[locale].feedback;
		await openFeedbackForm(text, { kind: "improvement", entry: "menu" });
		const options: Record<string, unknown> =
			sentry.createForm.mock.calls[0]?.[0];
		const shown = Object.entries(options).filter(
			([key, value]) =>
				typeof value === "string" &&
				/(Text|Label|Placeholder|Title)$/.test(key),
		);
		// The 18 options Sentry shows in this form; name, email and the
		// trigger stay out (Helm opens the form from its own entry).
		expect(shown.map(([key]) => key).sort()).toEqual(
			[
				"formTitle",
				"messageLabel",
				"messagePlaceholder",
				"submitButtonLabel",
				"cancelButtonLabel",
				"confirmButtonLabel",
				"addScreenshotButtonLabel",
				"removeScreenshotButtonLabel",
				"highlightToolText",
				"hideToolText",
				"removeHighlightText",
				"successMessageText",
				"isRequiredLabel",
				"errorGenericText",
				"errorEmptyMessageText",
				"errorTimeoutText",
				"errorForbiddenText",
				"errorNoClientText",
			].sort(),
		);
		const helmText = new Set<unknown>(Object.values(text));
		for (const [key, value] of shown) {
			expect(helmText.has(value), key).toBe(true);
		}
	},
);
