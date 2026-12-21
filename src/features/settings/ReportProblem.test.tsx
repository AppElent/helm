import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { ReportProblem } from "./ReportProblem";

const sentry = vi.hoisted(() => ({
	getFeedback: vi.fn(),
	createForm: vi.fn(),
	appendToDom: vi.fn(),
	open: vi.fn(),
}));

vi.mock("@sentry/react", () => ({ getFeedback: sentry.getFeedback }));

beforeEach(() => {
	vi.clearAllMocks();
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

it("opens the feedback form in the reader's language, without name or email", async () => {
	renderRow();
	fireEvent.click(screen.getByRole("button", { name: "Probleem melden" }));
	await vi.waitFor(() => expect(sentry.open).toHaveBeenCalled());
	expect(sentry.appendToDom).toHaveBeenCalled();
	const options = sentry.createForm.mock.calls[0]?.[0];
	expect(options).toMatchObject({
		formTitle: "Probleem melden",
		submitButtonLabel: "Melding versturen",
	});
	expect(options).not.toHaveProperty("nameLabel");
	expect(options).not.toHaveProperty("emailLabel");
	expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("shows the fallback when the form cannot open", async () => {
	sentry.getFeedback.mockReturnValue(undefined);
	renderRow();
	fireEvent.click(screen.getByRole("button", { name: "Probleem melden" }));
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Een probleem melden kan hier niet.",
	);
});

it("shows the fallback when opening throws", async () => {
	sentry.createForm.mockRejectedValue(new Error("Unavailable"));
	renderRow();
	fireEvent.click(screen.getByRole("button", { name: "Probleem melden" }));
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Een probleem melden kan hier niet.",
	);
});
