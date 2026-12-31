// Copy for the Settings "Test data" section (docs/standards/test-data.md).
// Move these keys into the app's own message catalogs (docs/standards/i18n.md)
// under a `testData` namespace; keep the meaning, change wording only to match
// the app's voice. "Your other data stays" is a promise clear must keep.

export const testDataMessages = {
	en: {
		title: "Test data",
		description: "Load sample data to try the app. Clearing removes only test data and what you added to it.",
		load: "Load test data",
		loadConfirmTitle: "Load test data?",
		loadConfirmBody: "This replaces earlier test data, including what you added to it. Your other data stays.",
		loadConfirm: "Load",
		loaded: "Test data loaded",
		clear: "Clear test data",
		clearConfirmTitle: "Clear test data?",
		clearConfirmBody: "This removes all test data, including what you added to it. Your other data stays.",
		clearConfirm: "Clear",
		cleared: "Test data cleared",
		cancel: "Cancel",
		failed: "That didn't work. Try again.",
	},
	nl: {
		title: "Testdata",
		description: "Laad voorbeeldgegevens om de app uit te proberen. Wissen verwijdert alleen testdata en wat je daaraan toevoegde.",
		load: "Testdata laden",
		loadConfirmTitle: "Testdata laden?",
		loadConfirmBody: "Eerdere testdata wordt vervangen, ook wat je daaraan toevoegde. Je andere gegevens blijven staan.",
		loadConfirm: "Laden",
		loaded: "Testdata geladen",
		clear: "Testdata wissen",
		clearConfirmTitle: "Testdata wissen?",
		clearConfirmBody: "Alle testdata wordt verwijderd, ook wat je daaraan toevoegde. Je andere gegevens blijven staan.",
		clearConfirm: "Wissen",
		cleared: "Testdata gewist",
		cancel: "Annuleren",
		failed: "Dat lukte niet. Probeer het opnieuw.",
	},
} as const satisfies Record<"en" | "nl", Record<string, string>>;
