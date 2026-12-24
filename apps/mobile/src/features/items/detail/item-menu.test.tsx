import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { feedbackAvailable, showFeedback } from "../../../observability/sentry";
import { ItemMenu } from "./item-menu";

jest.mock("../../../observability/sentry", () => ({
	feedbackAvailable: jest.fn(() => true),
	showFeedback: jest.fn(),
}));

// The native toolbar menu as plain views: menus show their title, actions
// are buttons.
jest.mock("expo-router", () => {
	const { Pressable, Text, View } = require("react-native");
	const Toolbar = ({ children }: { children: ReactNode }) => (
		<View>{children}</View>
	);
	Toolbar.Menu = ({
		title,
		accessibilityLabel,
		children,
	}: {
		title?: string;
		accessibilityLabel?: string;
		children: ReactNode;
	}) => (
		<View accessibilityLabel={accessibilityLabel}>
			{title ? <Text>{title}</Text> : null}
			{children}
		</View>
	);
	Toolbar.MenuAction = ({
		children,
		onPress,
	}: {
		children: string;
		onPress: () => void;
	}) => (
		<Pressable accessibilityRole="button" onPress={onPress}>
			<Text>{children}</Text>
		</Pressable>
	);
	return { Stack: { Toolbar } };
});

function renderMenu() {
	return render(
		<LocaleProvider config={i18nConfig}>
			<ItemMenu itemId="it_42" />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	jest.clearAllMocks();
	jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});

it("has Report in the item menu, with Problem and Improvement", async () => {
	await renderMenu();
	expect(screen.getByLabelText("More")).toBeTruthy();
	expect(screen.getByText("Report")).toBeTruthy();
	expect(screen.getByRole("button", { name: "Problem" })).toBeTruthy();
	expect(screen.getByRole("button", { name: "Improvement" })).toBeTruthy();
});

it("opens the form for the chosen kind, about this item", async () => {
	await renderMenu();
	await fireEvent.press(screen.getByRole("button", { name: "Improvement" }));
	expect(showFeedback).toHaveBeenCalledWith({
		kind: "improvement",
		entry: "item",
		route: "/item/it_42",
		itemId: "it_42",
	});
	await fireEvent.press(screen.getByRole("button", { name: "Problem" }));
	expect(showFeedback).toHaveBeenLastCalledWith(
		expect.objectContaining({ kind: "problem", itemId: "it_42" }),
	);
});

it("shows the fallback when the form cannot open", async () => {
	jest.mocked(feedbackAvailable).mockReturnValueOnce(false);
	await renderMenu();
	await fireEvent.press(screen.getByRole("button", { name: "Problem" }));
	expect(showFeedback).not.toHaveBeenCalled();
	expect(Alert.alert).toHaveBeenCalledWith(
		"Reporting is not available here. Please try again later.",
	);
});
