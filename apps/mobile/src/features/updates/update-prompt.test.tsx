import { render } from "@testing-library/react-native";
import * as Updates from "expo-updates";
import { Alert, type AlertButton } from "react-native";
import { i18nConfig, LocaleProvider } from "../../i18n";
import { UpdatePrompt } from "./update-prompt";

function renderPrompt() {
	return render(
		<LocaleProvider config={i18nConfig}>
			<UpdatePrompt />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	jest.clearAllMocks();
	jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});

it("stays quiet while no update is pending", async () => {
	await renderPrompt();
	expect(Alert.alert).not.toHaveBeenCalled();
});

function pending(updateId: string) {
	return {
		isUpdatePending: true,
		downloadedUpdate: { updateId },
	} as ReturnType<typeof Updates.useUpdates>;
}

it("offers a restart once an update has downloaded, and restarts on tap", async () => {
	jest.mocked(Updates.useUpdates).mockReturnValueOnce(pending("u1"));
	await renderPrompt();
	expect(Alert.alert).toHaveBeenCalledTimes(1);
	const [title, , buttons] = jest.mocked(Alert.alert).mock.calls[0] ?? [];
	expect(title).toBe("Update ready");
	const restart = (buttons as AlertButton[]).find((b) => b.text === "Restart");
	restart?.onPress?.();
	expect(Updates.reloadAsync).toHaveBeenCalled();
});

it("asks once per downloaded update", async () => {
	jest.mocked(Updates.useUpdates).mockImplementation(() => pending("u1"));
	const { rerender } = await renderPrompt();
	const again = () =>
		rerender(
			<LocaleProvider config={i18nConfig}>
				<UpdatePrompt />
			</LocaleProvider>,
		);
	// "Later": the same update, in a fresh object, does not ask again.
	await again();
	expect(Alert.alert).toHaveBeenCalledTimes(1);
	// A newer download asks again.
	jest.mocked(Updates.useUpdates).mockImplementation(() => pending("u2"));
	await again();
	expect(Alert.alert).toHaveBeenCalledTimes(2);
	jest.mocked(Updates.useUpdates).mockImplementation(
		() =>
			({
				isUpdatePending: false,
			}) as ReturnType<typeof Updates.useUpdates>,
	);
});
