import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { feedbackTagger } from "../../lib/observability/feedback";
import { ReportProblem } from "./ReportProblem";

const sentry = vi.hoisted(() => ({
	getFeedback: vi.fn(),
	createForm: vi.fn(),
	open: vi.fn(),
}));

vi.mock("@sentry/react", () => ({ getFeedback: sentry.getFeedback }));
vi.mock("@tanstack/react-router", () => ({
	useRouterState: () => "/instellingen",
}));

beforeEach(() => {
	vi.clearAllMocks();
	sentry.createForm.mockResolvedValue({
		appendToDom: vi.fn(),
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

it("still opens the form from Settings, after the kind choice", async () => {
	renderRow();
	fireEvent.click(
		screen.getByRole("button", { name: "Probleem of idee melden" }),
	);
	fireEvent.click(
		screen.getByRole("button", { name: /^Verbetering/, hidden: true }),
	);
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	expect(sentry.createForm.mock.calls[0]?.[0]).toMatchObject({
		formTitle: "Verbetering voorstellen",
		submitButtonLabel: "Melding versturen",
	});
	expect(feedbackTagger.process({ type: "feedback" }).tags).toEqual({
		feedback_kind: "improvement",
		feedback_entry: "settings",
		route: "/instellingen",
	});
});
