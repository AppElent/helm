/**
 * Instellingen, Testdata (APP-2270, docs/standards/test-data.md): load and
 * clear marked test items. Web and iOS share this text; the section shows
 * only for accounts on `TEST_DATA_EMAILS`. "Your other data stays" is a
 * promise `testData.clear` keeps.
 */
const en = {
	testData: {
		title: "Test data",
		description:
			"Load sample items to try Helm. They never reach an agent, a route or a notification. Clearing removes only test data and what you added to it.",
		load: "Load test data",
		loading: "Loading…",
		loadConfirmTitle: "Load test data?",
		loadConfirmBody:
			"This replaces earlier test data, including what you added to it. Your other data stays.",
		loadConfirm: "Load",
		loaded: "Test data loaded",
		clear: "Clear test data",
		clearing: "Clearing…",
		clearConfirmTitle: "Clear test data?",
		clearConfirmBody:
			"This removes all test data, including what you added to it. Your other data stays.",
		clearConfirm: "Clear",
		cleared: "Test data cleared",
		cancel: "Cancel",
		failed: "That didn't work. Try again.",
	},
};

const nl = {
	testData: {
		title: "Testdata",
		description:
			"Laad voorbeelditems om Helm uit te proberen. Ze gaan nooit naar een agent, een route of een melding. Wissen verwijdert alleen testdata en wat je daaraan toevoegde.",
		load: "Testdata laden",
		loading: "Laden…",
		loadConfirmTitle: "Testdata laden?",
		loadConfirmBody:
			"Eerdere testdata wordt vervangen, ook wat je daaraan toevoegde. Je andere gegevens blijven staan.",
		loadConfirm: "Laden",
		loaded: "Testdata geladen",
		clear: "Testdata wissen",
		clearing: "Wissen…",
		clearConfirmTitle: "Testdata wissen?",
		clearConfirmBody:
			"Alle testdata wordt verwijderd, ook wat je daaraan toevoegde. Je andere gegevens blijven staan.",
		clearConfirm: "Wissen",
		cleared: "Testdata gewist",
		cancel: "Annuleren",
		failed: "Dat lukte niet. Probeer het opnieuw.",
	},
} satisfies typeof en;

export const testData = { en, nl };
