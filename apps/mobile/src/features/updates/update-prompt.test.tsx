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

it("offers a restart once an update has downloaded, and restarts on tap", async () => {
	jest.mocked(Updates.useUpdates).mockReturnValue({
		isUpdatePending: true,
		downloadedUpdate: { updateId: "u1" },
	} as ReturnType<typeof Updates.useUpdates>);
	const { rerender } = await renderPrompt();
	expect(Alert.alert).toHaveBeenCalledTimes(1);
	const [title, , buttons] = jest.mocked(Alert.alert).mock.calls[0] ?? [];
	expect(title).toBe("Update ready");
	const restart = (buttons as AlertButton[]).find((b) => b.text === "Restart");
	restart?.onPress?.();
	expect(Updates.reloadAsync).toHaveBeenCalled();

	// "Later" holds until the next download.
	await rerender(
		<LocaleProvider config={i18nConfig}>
			<UpdatePrompt />
		</LocaleProvider>,
	);
	expect(Alert.alert).toHaveBeenCalledTimes(1);
});
