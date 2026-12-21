import {
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import feed from "../../../../../../packages/core/src/__fixtures__/whats-new-feed.json";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { resetWhatsNewForTests } from "./use-whats-new";
import { WhatsNewScreen } from "./whats-new-screen";

jest.mock("expo-web-browser", () => ({
	openBrowserAsync: jest.fn(() => Promise.resolve({ type: "opened" })),
}));
jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: { version: "1.0.0" } },
}));

const fetchFeed = jest.spyOn(globalThis, "fetch");
const respond = (body: unknown) =>
	fetchFeed.mockImplementation(() =>
		Promise.resolve({
			ok: true,
			json: async () => body,
		} as unknown as Response),
	);

async function renderIn(locale: "nl" | "en") {
	(SecureStore.getItem as jest.Mock).mockImplementation((key: string) =>
		key === "helm.locale" ? locale : null,
	);
	await render(
		<LocaleProvider config={i18nConfig}>
			<WhatsNewScreen />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	jest.clearAllMocks();
	resetWhatsNewForTests();
	fetchFeed.mockReset();
	respond(feed);
});

it.each([
	["nl", "VERSIE 1.0.0", "deze versie", "5 december 2026", "Opgelost"],
	["en", "VERSION 1.0.0", "this version", "5 December 2026", "Fixed"],
] as const)(
	"lists the releases this phone may see, in %s",
	async (locale, header, current, date, fixed) => {
		await renderIn(locale);
		expect(await screen.findByText(header)).toBeTruthy();
		expect(screen.getByText(current)).toBeTruthy();
		expect(screen.getByText(date)).toBeTruthy();
		expect(screen.getByText(fixed)).toBeTruthy();
		// 1.1.0 is not in the App Store yet, and this phone runs 1.0.0.
		expect(screen.queryByText(/1\.1\.0/)).toBeNull();
	},
);

it("lays a screenshot out at its own size, with alt text in the reader's language", async () => {
	respond({
		...feed,
		releases: feed.releases.map((r) => ({ ...r, unreleased: false })),
	});
	await renderIn("nl");
	const shot = await screen.findByLabelText(
		"Een keuze met de knop Bespreek in T3 onder de opties",
	);
	expect(shot.props.style).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ aspectRatio: 402 / 630 }),
		]),
	);
});

it("says nothing yet for an empty feed and links to the page", async () => {
	respond({ ...feed, releases: [] });
	await renderIn("en");
	expect(await screen.findByText("Nothing to show yet.")).toBeTruthy();
	await fireEvent.press(screen.getByText("Everything on appelent.nl"));
	await waitFor(() =>
		expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(
			"https://appelent.nl/en/apps/helm/whats-new",
		),
	);
});

it("says so when the feed will not load, and still links to the page", async () => {
	fetchFeed.mockRejectedValue(new TypeError("Network request failed"));
	await renderIn("nl");
	expect(
		await screen.findByText("Wat er nieuw is, laadt nu niet."),
	).toBeTruthy();
	await fireEvent.press(screen.getByText("Alles op appelent.nl"));
	await waitFor(() =>
		expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(
			"https://appelent.nl/apps/helm/whats-new",
		),
	);
});
