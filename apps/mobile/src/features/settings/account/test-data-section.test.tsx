import { MESSAGES } from "@helm/core/messages";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { TestDataSection } from "./test-data-section";

const copy = MESSAGES.en.testData;
let mockAvailable: unknown = { available: true };
const mockLoad = jest.fn();
const mockClear = jest.fn();

jest.mock("convex/react", () => ({
	useQueries: () => ({ value: mockAvailable }),
	useMutation: (ref: unknown) => {
		const { getFunctionName } = jest.requireActual("convex/server");
		return getFunctionName(ref) === "testData:load" ? mockLoad : mockClear;
	},
}));

const alert = jest.spyOn(Alert, "alert");
/** The button the next confirm alert should tap. */
let tap: (buttons: AlertButton[]) => AlertButton | undefined;

beforeEach(() => {
	jest.clearAllMocks();
	mockAvailable = { available: true };
	mockLoad.mockResolvedValue({ items: 8 });
	mockClear.mockResolvedValue({ items: 8 });
	tap = (buttons) => buttons.find((button) => button.style !== "cancel");
	alert.mockImplementation((_title, _body, buttons?: AlertButton[]) => {
		if (buttons) tap(buttons)?.onPress?.();
	});
});

function renderSection() {
	return render(
		<LocaleProvider config={i18nConfig}>
			<TestDataSection />
		</LocaleProvider>,
	);
}

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe("TestDataSection", () => {
	it("stays hidden for an account off the list, and when the check fails", async () => {
		mockAvailable = { available: false };
		const { rerender } = await renderSection();
		expect(screen.queryByText(copy.load)).toBeNull();
		mockAvailable = new Error("offline");
		await rerender(
			<LocaleProvider config={i18nConfig}>
				<TestDataSection />
			</LocaleProvider>,
		);
		expect(screen.queryByText(copy.load)).toBeNull();
	});

	it("loads after the confirm and says so", async () => {
		await renderSection();
		await fireEvent.press(screen.getByText(copy.load));
		await flush();
		expect(alert).toHaveBeenCalledWith(
			copy.loadConfirmTitle,
			copy.loadConfirmBody,
			expect.any(Array),
		);
		expect(mockLoad).toHaveBeenCalledWith({});
		expect(alert).toHaveBeenCalledWith(copy.loaded);
		expect(mockClear).not.toHaveBeenCalled();
	});

	it("clears after the destructive confirm and says so", async () => {
		await renderSection();
		await fireEvent.press(screen.getByText(copy.clear));
		await flush();
		const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
		expect(buttons.find((b) => b.text === copy.clearConfirm)?.style).toBe(
			"destructive",
		);
		expect(mockClear).toHaveBeenCalledWith({});
		expect(alert).toHaveBeenCalledWith(copy.cleared);
	});

	it("does nothing when cancelled", async () => {
		tap = (buttons) => buttons.find((button) => button.style === "cancel");
		await renderSection();
		await fireEvent.press(screen.getByText(copy.clear));
		await flush();
		expect(mockClear).not.toHaveBeenCalled();
	});

	it("says when it failed", async () => {
		mockLoad.mockRejectedValue(new Error("offline"));
		await renderSection();
		await fireEvent.press(screen.getByText(copy.load));
		await flush();
		expect(alert).toHaveBeenCalledWith(copy.title, copy.failed);
		expect(screen.getByText(copy.load)).toBeTruthy();
	});
});
