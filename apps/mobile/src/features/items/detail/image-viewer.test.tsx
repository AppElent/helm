import type { ImagePreview } from "@helm/core/rich-text";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, Dimensions, Linking } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { ImageViewer } from "./image-viewer";

jest.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const IMAGES: ImagePreview[] = [
	{ alt: "Voor", url: "https://github.com/user-attachments/assets/a" },
	{ alt: "Na", url: "https://github.com/user-attachments/assets/b" },
	{ alt: "", url: "https://example.com/dark.png" },
];

const show = (
	images: ImagePreview[],
	index: number | null,
	onClose = jest.fn(),
) =>
	render(
		<LocaleProvider config={i18nConfig}>
			<ImageViewer images={images} index={index} onClose={onClose} />
		</LocaleProvider>,
	);

// The locale follows the device; match both catalogs.
const position = (index: number, count: number) =>
	new RegExp(`(Image|Afbeelding) ${index} (of|van) ${count}`);
const next = () =>
	screen.getByRole("button", { name: /Next image|Volgende afbeelding/ });
const previous = () =>
	screen.getByRole("button", { name: /Previous image|Vorige afbeelding/ });

it("stays closed without an index", async () => {
	await show(IMAGES, null);
	expect(screen.queryByTestId("image-viewer")).toBeNull();
});

it("opens at the tapped image and moves with the buttons, stopping at the ends", async () => {
	await show(IMAGES, 1);
	expect(screen.getByText(position(2, 3))).toBeTruthy();
	await fireEvent.press(next());
	expect(screen.getByText(position(3, 3))).toBeTruthy();
	expect(next().props.accessibilityState).toMatchObject({ disabled: true });
	await fireEvent.press(next());
	expect(screen.getByText(position(3, 3))).toBeTruthy();
	await fireEvent.press(previous());
	await fireEvent.press(previous());
	expect(screen.getByText(position(1, 3))).toBeTruthy();
	expect(previous().props.accessibilityState).toMatchObject({ disabled: true });
});

it("follows a swipe to another page", async () => {
	await show(IMAGES, 0);
	await fireEvent(screen.getByTestId("image-pager"), "momentumScrollEnd", {
		nativeEvent: {
			contentOffset: { x: Dimensions.get("window").width * 2, y: 0 },
		},
	});
	expect(screen.getByText(position(3, 3))).toBeTruthy();
});

it("closes with the close button", async () => {
	const onClose = jest.fn();
	await show(IMAGES, 0, onClose);
	await fireEvent.press(screen.getByRole("button", { name: /Close|Sluiten/ }));
	expect(onClose).toHaveBeenCalled();
});

it("shows one image without position, previous or next", async () => {
	await show(IMAGES.slice(0, 1), 0);
	expect(screen.queryByText(position(1, 1))).toBeNull();
	expect(
		screen.queryByRole("button", { name: /Next image|Volgende afbeelding/ }),
	).toBeNull();
});

it("offers the original when an image fails", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	await show(IMAGES.slice(0, 1), 0);
	await fireEvent(screen.getByLabelText("Voor"), "error");
	expect(
		screen.getByText(/This image did not load|Deze afbeelding laadt niet/),
	).toBeTruthy();
	await fireEvent.press(
		screen.getByRole("link", { name: /Open original|Open origineel/ }),
	);
	expect(openURL).toHaveBeenCalledWith(IMAGES[0]?.url);
});

it("stays open and closable when images go away while it is open", async () => {
	const onClose = jest.fn();
	const view = await show(IMAGES, 2, onClose);
	expect(screen.getByText(position(3, 3))).toBeTruthy();
	await view.rerender(
		<LocaleProvider config={i18nConfig}>
			<ImageViewer images={IMAGES.slice(0, 2)} index={2} onClose={onClose} />
		</LocaleProvider>,
	);
	expect(screen.getByText(position(2, 2))).toBeTruthy();
	await fireEvent.press(
		screen.getByRole("button", { name: /^(Close|Sluiten)$/ }),
	);
	expect(onClose).toHaveBeenCalled();
});

it("tells VoiceOver which image is on screen after a move", async () => {
	const announce = jest
		.spyOn(AccessibilityInfo, "announceForAccessibility")
		.mockImplementation(() => undefined);
	// jest-expo's mock keeps the calls of earlier tests.
	announce.mockClear();
	await show(IMAGES, 0);
	expect(announce).not.toHaveBeenCalled();
	await fireEvent.press(next());
	expect(announce).toHaveBeenCalledWith(
		expect.stringMatching(/^Na, (Image|Afbeelding) 2 (of|van) 3$/),
	);
	announce.mockRestore();
});

it("closes for good when all images go away", async () => {
	const onClose = jest.fn();
	const view = await show(IMAGES, 1, onClose);
	await view.rerender(
		<LocaleProvider config={i18nConfig}>
			<ImageViewer images={[]} index={1} onClose={onClose} />
		</LocaleProvider>,
	);
	expect(onClose).toHaveBeenCalledTimes(1);
	expect(screen.queryByTestId("image-viewer")).toBeNull();
});
