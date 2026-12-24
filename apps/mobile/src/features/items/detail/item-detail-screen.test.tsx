import type { Item } from "@helm/core/items";
import {
	act,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react-native";
import { Linking } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { type } from "../../../ui/theme";
import { ItemDetailScreen } from "./item-detail-screen";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
	useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));
jest.mock("./item-menu", () => ({ ItemMenu: () => null }));
jest.mock("expo-network", () => ({
	useNetworkState: () => ({ isConnected: true }),
}));
jest.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
const mockCard = jest.fn((_props: { factory: boolean }) => null);
jest.mock("./open-in-t3-card", () => ({
	OpenInT3Card: (props: { factory: boolean }) => mockCard(props),
}));
jest.mock("../../answer/queue/answer-queue", () => ({
	useAnswerQueue: () => {
		// The queue keeps the note's sending state, outside the screen.
		const sending = require("react").useSyncExternalStore(
			mockNoteStore.subscribe,
			() => mockNoteStore.sending,
		);
		return {
			pendingFor: () => mockPending,
			draftFor: () => undefined,
			clearDraft: mockClearDraft,
			keepDraft: mockKeepDraft,
			sentNoteFor: () => mockSentNote,
			isNoteSending: () => sending,
			setNoteSending: (_id: string, on: boolean) => mockNoteStore.set(on),
			submit: jest.fn(),
		};
	},
}));
const mockNoteStore = {
	sending: false,
	listeners: new Set<() => void>(),
	subscribe(listener: () => void) {
		mockNoteStore.listeners.add(listener);
		return () => mockNoteStore.listeners.delete(listener);
	},
	set(on: boolean) {
		mockNoteStore.sending = on;
		for (const listener of mockNoteStore.listeners) listener();
	},
};

let mockPending: unknown;
const mockClearDraft = jest.fn();
const mockKeepDraft = jest.fn();
let mockSentNote: { text: string; seq: number } | undefined;
const THREAD = { id: "thr_1", url: "t3-thread://v2/env/thr_1" };
const mockItem = {
	id: "item_1",
	kind: "hands",
	status: "open",
	section: "now",
	title: "Rotate the Sentry token",
	options: [{ label: "Gedaan" }],
	refs: [
		{
			kind: "issue",
			provider: "Linear",
			externalId: "APP-1",
			url: "https://linear.app/x",
		},
		{ kind: "thread", provider: "T3", externalId: THREAD.id, url: THREAD.url },
	],
	links: [],
	createdAt: Date.now(),
	version: 1,
	origin: { type: "mcp", client: "OpenBot" },
} as unknown as Item;
let mockCurrent: Item = mockItem;
let mockSettings: { t3Factory: boolean } | undefined;
let mockConnections: { kind: string; provider: string; status: string }[] = [];
const mockRefPreview = jest.fn(
	async (_ref: { kind: string; url: string }): Promise<unknown> => null,
);
jest.mock("../../../data/helm-data", () => ({
	useItem: () => mockCurrent,
	useSetupProposal: () => null,
	useItemNotes: () => mockNotes,
	useSettings: () => mockSettings,
	useConnections: () => ({ connections: mockConnections }),
	useHelmActions: () => mockActions,
	usePreviewCache: () => mockCache,
	useRuleReview: () => null,
	useHelmData: () => ({ useRules: () => [], useActions: () => mockActions }),
}));
let mockNotes: unknown[] = [];
const mockAddNote = jest.fn(
	async (_input: { itemId: string; text: string }): Promise<void> => {},
);
const mockActions = {
	addNote: (input: { itemId: string; text: string }) => mockAddNote(input),
	refPreview: (ref: { kind: string; url: string }) => mockRefPreview(ref),
};
const mockCache = {
	peek: () => undefined,
	read: (_key: string, fetch: () => Promise<unknown>) => fetch(),
};

it("shows Open in T3 only once the account's settings are in (APP-1960)", async () => {
	mockCurrent = mockItem;
	mockSettings = undefined;
	const view = await render(
		<LocaleProvider config={i18nConfig}>
			<ItemDetailScreen id={mockItem.id} />
		</LocaleProvider>,
	);
	expect(mockCard).not.toHaveBeenCalled();
	mockSettings = { t3Factory: true };
	await view.rerender(
		<LocaleProvider config={i18nConfig}>
			<ItemDetailScreen id={mockItem.id} />
		</LocaleProvider>,
	);
	expect(mockCard).toHaveBeenLastCalledWith({ factory: true, item: mockItem });
	mockSettings = undefined;
});

it("opens the T3 thread in Links in the T3 app", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	await render(
		<LocaleProvider config={i18nConfig}>
			<ItemDetailScreen id={mockItem.id} />
		</LocaleProvider>,
	);
	await fireEvent.press(screen.getByRole("button", { name: /Thread/ }));
	expect(openURL).toHaveBeenCalledWith(THREAD.url);
});

it("shows a T3 thread without a link as a row that opens nothing (APP-1940)", async () => {
	const openURL = jest
		.spyOn(Linking, "openURL")
		.mockClear()
		.mockResolvedValue(undefined);
	mockCurrent = {
		...mockItem,
		refs: [{ kind: "thread", provider: "T3", externalId: THREAD.id, url: "" }],
	} as unknown as Item;
	try {
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockItem.id} />
			</LocaleProvider>,
		);
		expect(screen.getByText(/Thread/)).toBeTruthy();
		expect(screen.queryByRole("button", { name: /Thread/ })).toBeNull();
		expect(openURL).not.toHaveBeenCalled();
	} finally {
		mockCurrent = mockItem;
	}
});

it("opens a Linear issue in Links in the Linear app, not the in-app browser", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	const { openBrowserAsync } = jest.requireMock("expo-web-browser");
	openBrowserAsync.mockClear();
	await render(
		<LocaleProvider config={i18nConfig}>
			<ItemDetailScreen id={mockItem.id} />
		</LocaleProvider>,
	);
	await fireEvent.press(screen.getByRole("button", { name: /APP-1/ }));
	expect(openURL).toHaveBeenCalledWith("https://linear.app/x");
	expect(openBrowserAsync).not.toHaveBeenCalled();
});

it("opens the preview sheet for a Linear issue Helm can read (APP-1944)", async () => {
	const openURL = jest
		.spyOn(Linking, "openURL")
		.mockClear()
		.mockResolvedValue(undefined);
	mockPush.mockClear();
	mockConnections = [{ kind: "issues", provider: "Linear", status: "active" }];
	mockCurrent = {
		...mockItem,
		refs: [
			{
				kind: "issue",
				provider: "Linear",
				externalId: "APP-1",
				url: "https://linear.app/acme/issue/APP-1",
				state: "Todo",
			},
		],
	} as unknown as Item;
	try {
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockItem.id} />
			</LocaleProvider>,
		);
		await fireEvent.press(screen.getByRole("button", { name: /APP-1/ }));
		expect(mockPush).toHaveBeenCalledWith({
			pathname: "/voorbeeld",
			params: {
				kind: "issue",
				url: encodeURIComponent("https://linear.app/acme/issue/APP-1"),
				externalId: "APP-1",
				state: "Todo",
			},
		});
		expect(openURL).not.toHaveBeenCalled();
	} finally {
		mockConnections = [];
		mockCurrent = mockItem;
	}
});

describe("the Issues section (APP-1993)", () => {
	const twoIssues = {
		...mockItem,
		refs: [
			{
				kind: "issue",
				provider: "Linear",
				externalId: "APP-1",
				url: "https://linear.app/acme/issue/APP-1",
				state: "Todo",
			},
			{
				kind: "issue",
				provider: "Linear",
				externalId: "APP-2",
				url: "https://linear.app/acme/issue/APP-2",
			},
			{
				kind: "thread",
				provider: "T3",
				externalId: THREAD.id,
				url: THREAD.url,
			},
		],
	} as unknown as Item;

	beforeEach(() => mockRefPreview.mockClear());

	afterEach(() => {
		mockConnections = [];
		mockCurrent = mockItem;
		mockRefPreview.mockReset();
		mockRefPreview.mockResolvedValue(null);
	});

	it("lists every issue with its title and status, and keeps them out of Links", async () => {
		mockConnections = [
			{ kind: "issues", provider: "Linear", status: "active" },
		];
		mockCurrent = twoIssues;
		mockRefPreview.mockImplementation(async (ref) =>
			ref.url.endsWith("APP-1")
				? {
						kind: "issue",
						url: ref.url,
						key: "APP-1",
						title: "Rotate the token",
						state: "In Progress",
						stateType: "started",
						priority: 2,
					}
				: null,
		);
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockItem.id} />
			</LocaleProvider>,
		);
		expect(await screen.findByText("Rotate the token")).toBeTruthy();
		expect(screen.getByText("In Progress")).toBeTruthy();
		expect(screen.getByText("APP-2")).toBeTruthy();
		// A failed read keeps the key and link.
		expect(
			screen.getByText(
				/Titel en status niet beschikbaar|Title and status unavailable/,
			),
		).toBeTruthy();
		expect(screen.getAllByText(/APP-1$/)).toHaveLength(1);
		expect(mockRefPreview).toHaveBeenCalledTimes(2);
	});

	it("reads nothing without a Linear connection and still shows the keys", async () => {
		mockCurrent = twoIssues;
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockItem.id} />
			</LocaleProvider>,
		);
		expect(screen.getByText("APP-1")).toBeTruthy();
		expect(screen.getByText("APP-2")).toBeTruthy();
		expect(mockRefPreview).not.toHaveBeenCalled();
	});
});

const prompt = (overrides: Partial<Item>) =>
	({
		...mockItem,
		kind: "permission",
		section: "choice",
		title: "Claude wil een opdracht uitvoeren",
		question: "Toestaan?",
		summary: "Bash · ~/Developer/helm",
		details: "pnpm verify",
		options: [{ label: "Sta toe" }, { label: "Weiger" }],
		refs: [],
		...overrides,
	}) as Item;

describe("a prompt the terminal answered first (APP-1838)", () => {
	afterEach(() => {
		mockCurrent = mockItem;
	});

	it("says so, shows the command and offers no answer", async () => {
		mockCurrent = prompt({
			status: "resolved",
			outcome: "answeredElsewhere",
			closedAt: Date.now(),
		});
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		expect(screen.getByText(/Already answered in the terminal/)).toBeTruthy();
		expect(screen.getByText("pnpm verify")).toBeTruthy();
		expect(screen.queryByText("Toestaan?")).toBeNull();
		expect(screen.queryByRole("button", { name: "Sta toe" })).toBeNull();
	});

	it("keeps other closed items out of reach", async () => {
		mockCurrent = prompt({ status: "resolved", outcome: "obsolete" });
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		expect(screen.queryByText("pnpm verify")).toBeNull();
	});
});

describe("a plan's code block (APP-1899)", () => {
	afterEach(() => {
		mockCurrent = mockItem;
	});

	it("shows the code in a monospace block with its indentation", async () => {
		mockCurrent = prompt({
			kind: "plan",
			title: "Claude heeft een plan",
			summary: undefined,
			details: "## Plan\n```ts\nif (x) {\n  y();\n}\n```",
			options: [{ label: "Akkoord" }],
		});
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockItem.id} />
			</LocaleProvider>,
		);
		const block = screen.getByTestId("copy-block");
		const code = screen.getByText("if (x) {\n  y();\n}");
		expect(block).toContainElement(code);
		expect(code).toHaveStyle({ fontFamily: "Menlo" });
	});
});

describe("copying code in any item (APP-1995)", () => {
	afterEach(() => {
		mockCurrent = mockItem;
	});

	const choice = (overrides: Partial<Item>) =>
		({
			...mockItem,
			kind: "choice",
			section: "choice",
			title: "Welke route?",
			question: "Kies er een",
			options: [{ label: "A" }, { label: "B" }],
			...overrides,
		}) as Item;

	it("gives a long value in the summary a copy block that copies it whole", async () => {
		const { setStringAsync } = jest.requireMock("expo-clipboard");
		const command =
			"pnpm exec convex run migrations:backfill --prod-like --batch 50";
		mockCurrent = choice({
			summary: `Draai \`${command}\` eerst, en kies daarna. Kort: \`pnpm verify\`.`,
		});
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		const block = screen.getByTestId("copy-block");
		expect(within(block).getByText(command)).toBeOnTheScreen();
		expect(
			screen.getByText("eerst, en kies daarna. Kort: pnpm verify."),
		).toBeOnTheScreen();
		await fireEvent.press(within(block).getByRole("button"));
		expect(setStringAsync).toHaveBeenCalledWith(command);
	});

	it("gives a long value in a datamodel's existing data a copy block", async () => {
		const { setStringAsync } = jest.requireMock("expo-clipboard");
		const command =
			"pnpm exec convex run migrations:backfillDevices --batch 50";
		mockCurrent = choice({
			kind: "datamodel",
			section: "design",
			existingData: `Draai eerst \`${command}\`.`,
		});
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		const block = screen.getByTestId("copy-block");
		await fireEvent.press(within(block).getByRole("button"));
		expect(setStringAsync).toHaveBeenCalledWith(command);
	});

	it("copies a multi-line fenced block in the details as one string", async () => {
		const { setStringAsync } = jest.requireMock("expo-clipboard");
		mockCurrent = choice({
			summary: "Zie de details.",
			details: "Zo:\n```sh\npnpm install\npnpm verify\n  && pnpm build\n```",
		});
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		await fireEvent.press(screen.getByText("Details"));
		const block = screen.getByTestId("copy-block");
		await fireEvent.press(within(block).getByRole("button"));
		expect(setStringAsync).toHaveBeenCalledWith(
			"pnpm install\npnpm verify\n  && pnpm build",
		);
	});

	it("copies a heading's long value and keeps numbering after a fenced block", async () => {
		const { setStringAsync } = jest.requireMock("expo-clipboard");
		const command = "pnpm exec convex run migrations:backfill --batch 50";
		mockCurrent = choice({
			summary: `## Run \`${command}\`\n1. Eerst\n\`\`\`\nls\n\`\`\`\n2. Dan`,
		});
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		expect(screen.getByText("2.")).toBeOnTheScreen();
		expect(screen.queryAllByText("1.")).toHaveLength(1);
		const [heading] = screen.getAllByTestId("copy-block");
		await fireEvent.press(within(heading as never).getByRole("button"));
		expect(setStringAsync).toHaveBeenCalledWith(command);
	});

	it("copies a permission prompt's command whole with one tap", async () => {
		const { setStringAsync } = jest.requireMock("expo-clipboard");
		const command =
			"pnpm exec convex run seed:reset && pnpm exec convex run seed:demo";
		mockCurrent = prompt({ details: command });
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		await fireEvent.press(screen.getByRole("button", { name: "Copy" }));
		expect(setStringAsync).toHaveBeenCalledWith(command);
	});
});

jest.mock("expo-clipboard", () => ({
	setStringAsync: jest.fn(() => Promise.resolve(true)),
}));

describe("a hands item's step values (APP-1941)", () => {
	afterEach(() => {
		mockCurrent = mockItem;
	});

	const spotify = {
		...mockItem,
		title: "Spotify-app aanmaken",
		details: [
			"1. Klik **Create app**: naam `Arcade Club content`, redirect URI `http://127.0.0.1:8888/callback`, vink **Web API** aan.",
			"2. Run `pnpm infisical secrets set spotify-client-secret --env=dev` en plak het secret.",
			"Klaar als: `https://example.com/a/very/long/path/that/is/long` werkt nu.",
		].join("\n"),
	} as Item;

	it("keeps values in the sentence, in order, and copies one on tap", async () => {
		const { setStringAsync } = jest.requireMock("expo-clipboard");
		mockCurrent = spotify;
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={spotify.id} />
			</LocaleProvider>,
		);
		expect(
			screen.getByText(
				"1. Klik Create app: naam Arcade Club content, redirect URI http://127.0.0.1:8888/callback, vink Web API aan.",
			),
		).toBeOnTheScreen();
		await fireEvent.press(screen.getByText("http://127.0.0.1:8888/callback"));
		expect(setStringAsync).toHaveBeenCalledWith(
			"http://127.0.0.1:8888/callback",
		);
		expect(
			screen.getByText("http://127.0.0.1:8888/callback ✓"),
		).toBeOnTheScreen();
		expect(
			screen.getByText(
				"Klaar als: https://example.com/a/very/long/path/that/is/long werkt nu.",
			),
		).toBeOnTheScreen();
	});

	it("gives a long value its own copy block after the words that name it", async () => {
		const { setStringAsync } = jest.requireMock("expo-clipboard");
		mockCurrent = spotify;
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={spotify.id} />
			</LocaleProvider>,
		);
		const block = screen.getByTestId("copy-block");
		expect(
			screen.getByText(
				"pnpm infisical secrets set spotify-client-secret --env=dev",
			),
		).toBeOnTheScreen();
		expect(screen.getByText("en plak het secret.")).toBeOnTheScreen();
		await fireEvent.press(within(block).getByRole("button"));
		expect(setStringAsync).toHaveBeenCalledWith(
			"pnpm infisical secrets set spotify-client-secret --env=dev",
		);
	});
});

describe("inline code in a question (APP-2013)", () => {
	afterEach(() => {
		mockCurrent = mockItem;
	});

	const datamodel = (overrides: Partial<Item>) =>
		({
			...mockItem,
			kind: "datamodel",
			section: "design",
			title: "Nieuwe index",
			options: [{ label: "Ja" }, { label: "Nee" }],
			...overrides,
		}) as Item;

	it("shows the code without backticks, in monospace, at the question's size", async () => {
		mockCurrent = datamodel({
			question:
				"Mag de nieuwe index `by_group_and_pinned` op `notes` gebouwd worden?",
		});
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		expect(
			screen.getByText(
				"Mag de nieuwe index by_group_and_pinned op notes gebouwd worden?",
			),
		).toBeOnTheScreen();
		expect(screen.queryByText(/`/)).toBeNull();
		const code = screen.getByText("by_group_and_pinned");
		expect(code).toHaveStyle({ fontFamily: "Menlo" });
		expect(code).not.toHaveStyle({ fontSize: type.body.fontSize });
	});

	it("keeps a sentence's closing punctuation off its own line after a copy block", async () => {
		const value = "by_group_and_pinned_and_deletedAt_and_updatedAt";
		mockCurrent = datamodel({
			question: "Bouwen?",
			existingData: `Bestaande notities komen in \`${value}\`.`,
		});
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockCurrent.id} />
			</LocaleProvider>,
		);
		expect(
			within(screen.getByTestId("copy-block")).getByText(value),
		).toBeOnTheScreen();
		expect(screen.getByText("Bestaande notities komen in")).toBeOnTheScreen();
		expect(screen.queryByText(".")).toBeNull();
	});
});

describe("a note without an answer (APP-1833)", () => {
	const view = () =>
		render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockItem.id} />
			</LocaleProvider>,
		);

	it("sends the note field without answering and clears it", async () => {
		mockAddNote.mockClear();
		await view();
		const send = screen.getByRole("button", { name: "Send note only" });
		expect(send.props.accessibilityState?.disabled).toBe(true);
		await fireEvent.changeText(
			screen.getByPlaceholderText("Note (optional)"),
			"Waarom zo?",
		);
		await fireEvent.press(
			screen.getByRole("button", { name: "Send note only" }),
		);
		expect(mockAddNote).toHaveBeenCalledWith({
			itemId: "item_1",
			text: "Waarom zo?",
		});
		expect(screen.getByPlaceholderText("Note (optional)").props.value).toBe("");
		expect(mockClearDraft).toHaveBeenCalledWith("item_1", "Waarom zo?");
	});

	it("keeps the text and shows why when sending fails", async () => {
		mockAddNote.mockRejectedValueOnce(
			Object.assign(new Error("x"), { data: { code: "notesLimit" } }),
		);
		await view();
		await fireEvent.changeText(
			screen.getByPlaceholderText("Note (optional)"),
			"Nog een",
		);
		await fireEvent.press(
			screen.getByRole("button", { name: "Send note only" }),
		);
		expect(screen.getByText(/at most 20 notes/)).toBeTruthy();
		// Kept in the queue too, so it survives going back.
		expect(mockKeepDraft).toHaveBeenCalledWith("item_1", "Nog een");
		expect(screen.getByPlaceholderText("Note (optional)").props.value).toBe(
			"Nog een",
		);
	});

	it("lists the notes with their state and the agent's reply", async () => {
		mockNotes = [
			{ id: "n1", itemId: "item_1", text: "Eerste", at: 1, waiting: true },
			{
				id: "n2",
				itemId: "item_1",
				text: "Tweede",
				at: 2,
				waiting: false,
				fetchedAt: 3,
				ack: { result: "Details aangepast", at: 4 },
			},
		];
		try {
			await view();
			expect(screen.getByText("NOTES")).toBeTruthy();
			expect(screen.getByText("Eerste")).toBeTruthy();
			expect(screen.getByText("Waiting for the agent")).toBeTruthy();
			expect(screen.getByText("Handled by the agent")).toBeTruthy();
			expect(screen.getByText("Agent: Details aangepast")).toBeTruthy();
		} finally {
			mockNotes = [];
		}
	});

	it("offers no note-only button while an answer to the item waits", async () => {
		mockPending = { phase: "undo", input: { choiceIndex: 0 } };
		try {
			await view();
			expect(
				screen.queryByRole("button", { name: "Send note only" }),
			).toBeNull();
		} finally {
			mockPending = undefined;
		}
	});

	it("keeps a newer draft and locks the answers while a slow note is on its way", async () => {
		let release = () => {};
		mockAddNote.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		);
		await view();
		const field = () => screen.getByPlaceholderText("Note (optional)");
		await fireEvent.changeText(field(), "Eerste");
		await fireEvent.press(
			screen.getByRole("button", { name: "Send note only" }),
		);
		expect(
			screen.getByRole("button", { name: "Gedaan" }).props.accessibilityState
				?.disabled,
		).toBe(true);
		await fireEvent.changeText(field(), "Tweede");
		await act(async () => release());
		expect(field().props.value).toBe("Tweede");
		expect(
			screen.getByRole("button", { name: "Gedaan" }).props.accessibilityState
				?.disabled,
		).toBe(false);
	});

	it("clears the field when a note sent on an earlier visit is saved", async () => {
		const ui = await view();
		const field = () => screen.getByPlaceholderText("Note (optional)");
		await fireEvent.changeText(field(), "Eerder gestuurd");
		mockSentNote = { text: "Eerder gestuurd", seq: 1 };
		try {
			await ui.rerender(
				<LocaleProvider config={i18nConfig}>
					<ItemDetailScreen id={mockItem.id} />
				</LocaleProvider>,
			);
			expect(field().props.value).toBe("");
		} finally {
			mockSentNote = undefined;
		}
	});

	it("offers no note-only button on a pulled issue", async () => {
		mockCurrent = {
			...mockItem,
			origin: { type: "pull", provider: "Linear" },
		} as unknown as Item;
		try {
			await view();
			expect(
				screen.queryByRole("button", { name: "Send note only" }),
			).toBeNull();
		} finally {
			mockCurrent = mockItem;
		}
	});
});

it("opens a tapped preview image in the viewer, not the browser (APP-1836)", async () => {
	const openURL = jest
		.spyOn(Linking, "openURL")
		.mockClear()
		.mockResolvedValue(undefined);
	mockCurrent = {
		...mockItem,
		kind: "merge",
		details:
			"Voor en na:\n![Voor](https://github.com/user-attachments/assets/a)\n![Na](https://github.com/user-attachments/assets/b)",
	} as unknown as Item;
	try {
		await render(
			<LocaleProvider config={i18nConfig}>
				<ItemDetailScreen id={mockItem.id} />
			</LocaleProvider>,
		);
		expect(screen.queryByTestId("image-viewer")).toBeNull();
		await fireEvent.press(
			screen.getByRole("imagebutton", { name: /(View|Bekijk) Na/ }),
		);
		expect(screen.getByTestId("image-viewer")).toBeTruthy();
		expect(screen.getByText(/(Image|Afbeelding) 2 (of|van) 2/)).toBeTruthy();
		expect(openURL).not.toHaveBeenCalled();
	} finally {
		mockCurrent = mockItem;
	}
});
