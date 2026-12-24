import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { feedbackTagger } from "../../lib/observability/feedback";
import { useReport } from "./ReportDialog";

const sentry = vi.hoisted(() => ({
	getFeedback: vi.fn(),
	createForm: vi.fn(),
	appendToDom: vi.fn(),
	open: vi.fn(),
}));
const router = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("@sentry/react", () => ({ getFeedback: sentry.getFeedback }));
vi.mock("@tanstack/react-router", () => ({
	useRouterState: ({
		select,
	}: {
		select: (state: { location: { pathname: string } }) => string;
	}) => select({ location: { pathname: router.pathname } }),
}));

beforeEach(() => {
	vi.clearAllMocks();
	feedbackTagger.clear();
	router.pathname = "/";
	sentry.createForm.mockResolvedValue({
		appendToDom: sentry.appendToDom,
		open: sentry.open,
		removeFromDom: vi.fn(),
	});
	sentry.getFeedback.mockReturnValue({ createForm: sentry.createForm });
});

function Entry() {
	const report = useReport("menu");
	return (
		<>
			<button type="button" onClick={report.start}>
				Melden
			</button>
			{report.dialog}
		</>
	);
}

function renderEntry() {
	return render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<Entry />
		</LocaleProvider>,
	);
}

/** What the next feedback event would carry. */
const nextTags = () => feedbackTagger.process({ type: "feedback" }).tags;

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

it("sends an improvement from an item page with the item and the page", async () => {
	router.pathname = "/i/it_42";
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
		route: "/i/it_42",
		item_id: "it_42",
	});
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
