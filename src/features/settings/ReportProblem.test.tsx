import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { feedbackTagger } from "../../lib/observability/feedback";
import { ReportProblem } from "./ReportProblem";

const sentry = vi.hoisted(() => ({
	getFeedback: vi.fn(),
	createForm: vi.fn(),
	appendToDom: vi.fn(),
	open: vi.fn(),
}));

vi.mock("@sentry/react", () => ({ getFeedback: sentry.getFeedback }));
vi.mock("@tanstack/react-router", () => ({
	useRouterState: ({
		select,
	}: {
		select: (state: { location: { pathname: string } }) => unknown;
	}) => select({ location: { pathname: "/instellingen" } }),
	useMatches: ({
		select,
	}: {
		select: (matches: { routeId: string }[]) => unknown;
	}) => select([{ routeId: "/_app/instellingen" }]),
}));

beforeEach(() => {
	vi.clearAllMocks();
	feedbackTagger.clear();
	sentry.createForm.mockResolvedValue({
		appendToDom: sentry.appendToDom,
		open: sentry.open,
		removeFromDom: vi.fn(),
	});
	sentry.getFeedback.mockReturnValue({ createForm: sentry.createForm });
});

function renderRow() {
	return render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<ReportProblem />
		</LocaleProvider>,
	);
}

function chooseFromRow(kind: RegExp) {
	fireEvent.click(
		screen.getByRole("button", { name: "Probleem of idee melden" }),
	);
	fireEvent.click(screen.getByRole("button", { name: kind, hidden: true }));
}

it("opens the form from Settings in the reader's language, without name or email", async () => {
	renderRow();
	chooseFromRow(/^Probleem(?! of)/);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	expect(sentry.appendToDom).toHaveBeenCalled();
	const options = sentry.createForm.mock.calls[0]?.[0];
	expect(options).toMatchObject({
		formTitle: "Probleem melden",
		submitButtonLabel: "Melding versturen",
	});
	expect(options).not.toHaveProperty("nameLabel");
	expect(options).not.toHaveProperty("emailLabel");
	expect(screen.queryByRole("alert", { hidden: true })).not.toBeInTheDocument();
});

it("tags a suggestion from Settings", async () => {
	renderRow();
	chooseFromRow(/^Verbetering/);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	expect(sentry.createForm.mock.calls[0]?.[0]).toMatchObject({
		formTitle: "Verbetering voorstellen",
	});
	const event: { tags?: Record<string, unknown> } = {};
	feedbackTagger.tag(event);
	expect(event.tags).toEqual({
		feedback_kind: "improvement",
		feedback_entry: "settings",
		route: "/instellingen",
	});
});

it("shows the fallback when the form cannot open", async () => {
	sentry.getFeedback.mockReturnValue(undefined);
	renderRow();
	chooseFromRow(/^Probleem(?! of)/);
	expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
		"Melden kan hier niet. Probeer het later opnieuw.",
	);
});

it("shows the fallback when opening throws", async () => {
	sentry.createForm.mockRejectedValue(new Error("Unavailable"));
	renderRow();
	chooseFromRow(/^Probleem(?! of)/);
	expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
		"Melden kan hier niet. Probeer het later opnieuw.",
	);
	expect(sentry.open).not.toHaveBeenCalled();
});
