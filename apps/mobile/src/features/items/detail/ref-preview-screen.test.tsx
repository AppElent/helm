import { createCatalogCache } from "@helm/core/catalog-cache";
import type { RefPreview } from "@helm/core/ref-preview";
import { demoPreview } from "@helm/core/ref-preview-demo";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { RefPreviewScreen } from "./ref-preview-screen";

const mockBack = jest.fn();
jest.mock("expo-router", () => ({
	useRouter: () => ({ push: jest.fn(), back: mockBack }),
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
const mockRead = jest.fn<Promise<RefPreview | null>, [unknown]>();
let mockCache = createCatalogCache<RefPreview | null>();
const mockActions = { refPreview: (ref: unknown) => mockRead(ref) };
jest.mock("../../../data/helm-data", () => ({
	useHelmActions: () => mockActions,
	usePreviewCache: () => mockCache,
}));

const ISSUE = "https://linear.app/appelent/issue/APP-1944";

beforeEach(() => {
	mockCache = createCatalogCache<RefPreview | null>();
	mockBack.mockClear();
	mockRead.mockReset();
	jest.clearAllMocks();
});

function show(ref = { kind: "issue", url: ISSUE, externalId: "APP-1944" }) {
	return render(
		<LocaleProvider config={i18nConfig}>
			<RefPreviewScreen preview={ref} />
		</LocaleProvider>,
	);
}

it("shows the issue and opens it in the Linear app", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	mockRead.mockResolvedValue(demoPreview({ kind: "issue", url: ISSUE }));
	await show();
	expect(
		await screen.findByText("Link preview: first in Helm, then the app"),
	).toBeTruthy();
	expect(screen.getByText("Eric Jansen")).toBeTruthy();
	await fireEvent.press(screen.getByRole("button", { name: /Linear/ }));
	expect(mockBack).toHaveBeenCalled();
	expect(openURL).toHaveBeenCalledWith(ISSUE);
});

it("reuses a cached preview without reading again", async () => {
	mockRead.mockResolvedValue(demoPreview({ kind: "issue", url: ISSUE }));
	await mockCache.read(ISSUE, () => mockRead(null));
	mockRead.mockClear();
	await show();
	expect(
		screen.getByText("Link preview: first in Helm, then the app"),
	).toBeTruthy();
	expect(mockRead).not.toHaveBeenCalled();
});

it("closes and opens the app when Helm cannot read the link", async () => {
	const openURL = jest
		.spyOn(Linking, "openURL")
		.mockClear()
		.mockResolvedValue(undefined);
	mockRead.mockResolvedValue(null);
	await show();
	await screen.findByText(/APP-1944/);
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(mockBack).toHaveBeenCalled();
	expect(openURL).toHaveBeenCalledWith(ISSUE);
});

it("falls back the same way when the read fails", async () => {
	const openURL = jest
		.spyOn(Linking, "openURL")
		.mockClear()
		.mockResolvedValue(undefined);
	mockRead.mockRejectedValue(new Error("offline"));
	await show();
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(mockBack).toHaveBeenCalled();
	expect(openURL).toHaveBeenCalledWith(ISSUE);
});

it("opens and copies the link as the item has it, not the canonical one", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	const files = "https://github.com/AppElent/helm/pull/94/files";
	mockRead.mockResolvedValue(
		demoPreview({
			kind: "pr",
			url: "https://github.com/AppElent/helm/pull/94",
		}),
	);
	await show({ kind: "pr", url: files, externalId: "94" });
	await fireEvent.press(await screen.findByRole("button", { name: /GitHub/ }));
	expect(openURL).toHaveBeenCalledWith(files);
});

it("closes without reading or opening a link it may not preview", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	await show({ kind: "issue", url: "https://evil.example/x", externalId: "x" });
	expect(mockBack).toHaveBeenCalled();
	expect(mockRead).not.toHaveBeenCalled();
	expect(openURL).not.toHaveBeenCalled();
});
