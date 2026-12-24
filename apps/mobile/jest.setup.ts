/**
 * Native modules the component tests touch, replaced by the smallest fakes.
 * Tests exercise the telemetry calls without loading native Sentry or sending
 * anything.
 */
jest.mock("@sentry/react-native", () => ({
	init: jest.fn(),
	wrap: (component: unknown) => component,
	setTag: jest.fn(),
	setUser: jest.fn(),
	addEventProcessor: jest.fn(),
	showFeedbackForm: jest.fn(),
	enableFeedbackOnShake: jest.fn(),
	getClient: jest.fn(() => ({
		getIntegrationByName: () => ({}),
		on: jest.fn(),
	})),
	disableFeedbackOnShake: jest.fn(),
	expoRouterIntegration: jest.fn(() => ({ name: "ExpoRouter" })),
	feedbackIntegration: jest.fn(() => ({
		name: "Feedback",
		options: {},
		screenshotButtonOptions: {},
	})),
}));

jest.mock("@sentry/react-native/dist/js/feedback/FeedbackFormManager", () => ({
	SLIDE_ANIMATION_DURATION: 200,
	BACKGROUND_ANIMATION_DURATION: 200,
	FeedbackFormManager: {
		isFormVisible: jest.fn(() => false),
		show: jest.fn(),
		hide: jest.fn(),
	},
	ScreenshotButtonManager: {
		isFormVisible: jest.fn(() => false),
		hide: jest.fn(),
	},
}));

jest.mock("expo-updates", () => ({
	isEnabled: true,
	channel: "preview",
	useUpdates: jest.fn(() => ({ isUpdatePending: false })),
	reloadAsync: jest.fn(() => Promise.resolve()),
	checkForUpdateAsync: jest.fn(() => Promise.resolve({ isAvailable: false })),
	fetchUpdateAsync: jest.fn(() => Promise.resolve({ isNew: false })),
}));

jest.mock("expo-image-picker", () => ({
	launchImageLibraryAsync: jest.fn(),
}));

jest.mock("expo-secure-store", () => ({
	getItem: jest.fn(() => null),
	setItem: jest.fn(),
	deleteItemAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock("expo-localization", () => ({
	getLocales: () => [{ languageTag: "en-GB", languageCode: "en" }],
}));

jest.mock("expo-symbols", () => ({ SymbolView: () => null }));
