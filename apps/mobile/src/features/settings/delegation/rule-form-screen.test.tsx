import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { createFakeHelmData } from "../../../data/fake-helm-data";
import { HelmDataProvider } from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { AnswerDetailScreen } from "../../answered/detail/answer-detail-screen";
import { RuleFormScreen } from "./rule-form-screen";

const mockRouter = { back: jest.fn() };
jest.mock("expo-network", () => ({
	useNetworkState: () => ({ isConnected: true }),
}));
jest.mock("expo-router", () => ({
	useRouter: () => mockRouter,
	Stack: {
		Screen: ({
			options,
		}: {
			options: { headerRight: () => ReactNode; headerLeft: () => ReactNode };
		}) => [options.headerLeft(), options.headerRight()],
	},
}));
async function setup(element: ReactNode) {
	const data = createFakeHelmData();
	await render(
		<LocaleProvider config={i18nConfig}>
			<HelmDataProvider source={data}>{element}</HelmDataProvider>
		</LocaleProvider>,
	);
	return data;
}
beforeEach(() => jest.clearAllMocks());
const save = () => screen.getByRole("button", { name: "Save" });
it("drops sensitive sections and the high-risk exception when switching to a timed rule and validates pasted waits", async () => {
	const data = await setup(<RuleFormScreen id="rule_design" />);
	await fireEvent.press(screen.getByText("Merge"));
	await fireEvent(
		screen.getByLabelText("Also high-risk merges"),
		"valueChange",
		true,
	);
	await fireEvent.press(screen.getByText("Recommendation after a wait"));
	expect(screen.queryByText("Merge")).toBeNull();
	expect(screen.queryByText("Release")).toBeNull();
	for (const value of ["", "29", "30.1", "1e3", "10081"]) {
		await fireEvent.changeText(screen.getByLabelText("Wait in minutes"), value);
		expect(save()).toBeDisabled();
	}
	await fireEvent.changeText(screen.getByLabelText("Wait in minutes"), "10080");
	await fireEvent.press(save());
	expect(data.getState().rules[0]).toMatchObject({
		answerer: { type: "default", afterMinutes: 10080 },
		match: { sections: ["design"] },
		allowHighMerge: false,
	});
	expect(mockRouter.back).toHaveBeenCalledTimes(1);
});
it("keeps the selected client, scope and name after cancellation or save failure", async () => {
	const data = await setup(<RuleFormScreen />);
	const commit = jest
		.spyOn(data.actions, "saveRule")
		.mockResolvedValueOnce(false);
	const [agent] = screen.getAllByText("ag_t3");
	if (!agent) throw new Error("Missing delegate picker");
	await fireEvent.press(agent);
	await fireEvent.press(screen.getByText("Release"));
	await fireEvent.changeText(
		screen.getByLabelText("Name"),
		"Ontwerp voor Helm",
	);
	await fireEvent.press(save());
	expect(commit.mock.calls[0]?.[0]).toMatchObject({
		answerer: { clientId: "ag_t3" },
		match: { sections: ["release"] },
	});
	await fireEvent.press(save());
	expect(screen.getByText("You already have one with this name.")).toBeTruthy();
	expect(mockRouter.back).not.toHaveBeenCalled();
	await fireEvent.changeText(screen.getByLabelText("Name"), "Releases");
	await fireEvent.press(save());
	expect(mockRouter.back).toHaveBeenCalledTimes(1);
	expect(data.getState().rules[1]).toMatchObject({
		name: "Releases",
		answerer: { clientId: "ag_t3" },
		match: { sections: ["release"] },
	});
});
it("keeps the agent and reason on historical answers when a rule is removed", async () => {
	const data = await setup(<AnswerDetailScreen id="an_design_failed" />);
	expect(screen.getByText(/rule Ontwerp voor Helm/)).toBeTruthy();
	const rule = data.getState().rules[0];
	if (!rule) throw new Error("Missing sample rule");
	await act(() => data.actions.removeRule(rule._id));
	expect(screen.getByText(/rule deleted/)).toBeTruthy();
	expect(screen.getByText("T3 Code chose Akkoord on your behalf")).toBeTruthy();
	expect(screen.getByText("Reason: Graag met een QR-code.")).toBeTruthy();
});
