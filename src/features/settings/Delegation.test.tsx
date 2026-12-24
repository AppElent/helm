import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { HelmDataProvider } from "../../lib/helm";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { SessionProvider, stubSession } from "../../lib/session";
import { BehalfAnswer } from "../answered/BehalfAnswer";
import { DelegationTab } from "./Delegation";

vi.mock("@tanstack/react-router", () => ({
	useBlocker: () => ({ status: "idle" }),
}));

function open() {
	const api = createFakeHelm(demoState(Date.now()), { latencyMs: 0 });
	const save = vi.spyOn(api, "saveRule");
	const session = stubSession();
	const confirm = vi.spyOn(session, "confirmIdentity");
	render(
		<LocaleProvider config={i18nConfig} initialLocale="en">
			<SessionProvider value={session}>
				<HelmDataProvider api={api}>
					<DelegationTab />
				</HelmDataProvider>
			</SessionProvider>
		</LocaleProvider>,
	);
	fireEvent.click(screen.getByText("Create rule"));
	fireEvent.change(screen.getByLabelText("Agent"), {
		target: { value: "ag-hoe" },
	});
	fireEvent.change(screen.getByLabelText("Name"), {
		target: { value: "Engineering" },
	});
	return { api, save, confirm };
}

it("saves a sensitive rule only after confirmation and preserves the draft on cancellation", async () => {
	const { save, confirm, api } = open();
	const toggleRule = vi.spyOn(api, "setRuleEnabled");
	fireEvent.click(screen.getByLabelText("Merge"));
	fireEvent.click(screen.getByText("Save"));
	expect(save).not.toHaveBeenCalled();
	confirm.mockResolvedValueOnce(false);
	fireEvent.click(screen.getByText("Continue"));
	await screen.findByText(/Nothing was sent/);
	expect(save).not.toHaveBeenCalled();
	expect(screen.getByLabelText("Name")).toHaveValue("Engineering");
	fireEvent.click(screen.getByText("Save"));
	fireEvent.click(screen.getByText("Continue"));
	const toggle = await screen.findByRole("switch", { name: "Engineering" });
	expect(save).toHaveBeenCalledWith(
		expect.objectContaining({
			allowHighMerge: false,
			answerer: expect.objectContaining({ clientId: "ag-hoe" }),
		}),
		"stub-session-token",
	);
	fireEvent.click(toggle);
	await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
	fireEvent.click(toggle);
	await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
	expect(toggleRule).toHaveBeenLastCalledWith(
		expect.objectContaining({ enabled: false }),
		true,
		"stub-session-token",
	);
	fireEvent.click(screen.getByText("Engineering"));
	fireEvent.click(screen.getByText("Delete rule"));
	expect(screen.getByText(/Delete “Engineering”/)).toBeTruthy();
	fireEvent.click(screen.getAllByText("Delete rule").at(-1) as HTMLElement);
	await screen.findByText("No rules yet");
});

it("clears sensitive sections for defaults, validates waits and keeps a failed draft", async () => {
	const { save, api } = open();
	fireEvent.click(screen.getByLabelText("Merge"));
	fireEvent.click(screen.getByLabelText("Recommendation after a wait"));
	expect(screen.queryByLabelText("Merge")).toBeNull();
	expect(screen.queryByLabelText("Release")).toBeNull();
	expect(screen.getByText("Save")).toBeDisabled();
	fireEvent.click(screen.getByLabelText("Feedback"));
	const wait = screen.getByLabelText(/Wait in minutes/);
	fireEvent.change(wait, { target: { value: "29" } });
	expect(screen.getByText("Save")).toBeDisabled();
	fireEvent.change(wait, { target: { value: "60" } });
	api.setOffline(true);
	fireEvent.click(screen.getByText("Save"));
	await screen.findByText(/Something went wrong/);
	expect(wait).toHaveValue("60");
	api.setOffline(false);
	fireEvent.click(screen.getByText("Save"));
	await screen.findByRole("switch", { name: "Engineering" });
	expect(save).toHaveBeenLastCalledWith(
		expect.objectContaining({
			match: { maxTier: "low", sections: ["feedback"] },
			answerer: { type: "default", afterMinutes: 60 },
		}),
		undefined,
	);
});

it("shows the delegate's original name and reason after deleting the rule", () => {
	const [answer] = demoState(Date.now()).answers;
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<BehalfAnswer
				answer={{
					...answer,
					via: "delegate",
					delegate: { name: "Agent A", clientId: "a" },
					choice: "Ja",
					note: "Alle controles zijn geslaagd.",
				}}
			/>
		</LocaleProvider>,
	);
	expect(
		screen.getByText(/^Namens jou beantwoord door Agent A, Ja,/),
	).toBeTruthy();
	expect(screen.getByText(/regel verwijderd/)).toBeTruthy();
	expect(screen.getByText("Reden: Alle controles zijn geslaagd.")).toBeTruthy();
});

it("never silently broadens a restricted asker or inherits high merge permission after switching modes", async () => {
	const { save } = open();
	fireEvent.click(screen.getByLabelText("Merge"));
	fireEvent.click(screen.getByLabelText("High"));
	fireEvent.click(screen.getByLabelText("Also high-risk merges"));
	fireEvent.click(screen.getByLabelText("Any agent"));
	expect(screen.getByText("Save")).toBeDisabled();
	fireEvent.click(screen.getByLabelText("T3 Code · ag-t3"));
	fireEvent.click(screen.getByLabelText("Recommendation after a wait"));
	fireEvent.click(screen.getByLabelText("An agent"));
	fireEvent.click(screen.getByLabelText("Merge"));
	expect(screen.getByLabelText("Also high-risk merges")).not.toBeChecked();
	fireEvent.click(screen.getByText("Save"));
	fireEvent.click(screen.getByText("Continue"));
	await screen.findByRole("switch", { name: "Engineering" });
	expect(save).toHaveBeenCalledWith(
		expect.objectContaining({
			match: { maxTier: "high", sections: ["merge"], askers: ["ag-t3"] },
			allowHighMerge: false,
		}),
		"stub-session-token",
	);
});
