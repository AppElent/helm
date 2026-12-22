/**
 * The privacy page and the account data rows (APP-1953): web and iOS show
 * the same text. `{email}` is `PRIVACY_EMAIL` (`account.ts`).
 */
const en = {
	privacy: {
		title: "Privacy",
		link: "Privacy policy",
		updated: "Updated on 22 December 2026",
		back: "Back",
		sections: [
			{
				title: "Who we are",
				paragraphs: [
					"Helm is made by AppElent, the name under which Eric Jansen makes apps. AppElent is responsible for the personal data described here. Questions about this policy or your data: email {email}.",
				],
			},
			{
				title: "Your account",
				paragraphs: [
					"You sign in to Helm with your AppElent account, which all AppElent apps share: your name, your email address and the way you sign in (an email code, Apple or Microsoft). Helm adds a profile with your name, language and time zone.",
				],
			},
			{
				title: "What Helm stores",
				paragraphs: [
					"Helm stores what is waiting for you and what you did with it, to show it to you and keep your devices in step:",
					"Items that agents and your sources post to you (title, question, explanation, links and details), your answers and notes, and a history of who did what.",
					"The services you connect, such as an issue tracker or a webhook, with their tokens and secrets, encrypted. Helm only ever shows their last four characters. Sources read issues from a connected tracker every five minutes; routes and rules say where answers go and who may answer for you.",
					"Your settings and, for each iPhone you sign in on, its name, push and Live Activity tokens, and the public key of the Face ID confirmation. The private key never leaves the iPhone.",
				],
			},
			{
				title: "Agents and connected services",
				paragraphs: [
					"An agent you connect through MCP signs in with your AppElent account and can read and post items within the access you grant. Your answer goes to the agent that asked, and to the callbacks and services your routes name. Those receive what you answered, and they have their own privacy policy.",
				],
			},
			{
				title: "Services we use",
				paragraphs: [
					"These providers process data on our behalf, only to make Helm work: Clerk (sign-in, US), Convex (Helm's database, in the EU: Ireland), Cloudflare (hosting the web app), Sentry (crash and error reports, US: technical data, never your email address or your name; a problem report you send also holds your message and any screenshot you attach), Expo (building the iPhone app, delivering its updates, and passing its notifications to Apple: the section name and the item's title, US) and Apple (push notifications and Live Activities on your iPhone).",
					"Transfers outside the European Economic Area use appropriate safeguards, such as the EU-US Data Privacy Framework or the European Commission's standard contractual clauses. We do not sell your data, show no ads, and do not use your data for marketing or profiling.",
				],
			},
			{
				title: "Download and delete",
				paragraphs: [
					"Under Settings, Account, you download everything Helm stores about you as a JSON file, without secrets or tokens, and you delete your Helm data at once. Deleting needs a sign-in in the last five minutes. Your AppElent account and your data in other apps stay; you delete those in the app concerned or by emailing {email}.",
					"We keep your data as long as you use Helm. After you delete it, Helm keeps only that your account deleted its data, and when, so nothing is saved again until you start again; starting again removes that too. Error and problem reports are deleted within 90 days.",
					"You have the right to access, correct, delete or export your data, to restrict or object to its processing, and to withdraw your consent. For any other request, email {email}; we answer within a month. You can also complain to the Dutch Data Protection Authority (Autoriteit Persoonsgegevens) or the authority in your own country.",
					"Helm is not meant for children under 16. If we change this policy, we update the date at the top.",
				],
			},
		],
	},
	accountData: {
		title: "Your data",
		exportRow: "Download your data",
		exportHint:
			"Everything Helm stores about you, as a JSON file, without secrets or tokens.",
		exporting: "Preparing your file…",
		exportFailed: "Your data could not be downloaded. Please try again.",
		deleteRow: "Delete your Helm data",
		deleteHint:
			"Your AppElent account stays, and so does your data in other apps.",
		confirmTitle: "Delete your Helm data?",
		confirmBody:
			"Helm deletes your items, answers, history, connections and their secrets, sources, routes, rules, settings and devices. This cannot be undone. Your AppElent account stays, and agents you connected keep their access to it, but Helm saves nothing from them or from your other devices until you choose Start again. You are signed out afterwards.",
		confirm: "Delete everything",
		cancel: "Cancel",
		deleting: "Deleting…",
		deleteFailed:
			"Helm could not confirm whether deleting finished: some or all of your Helm data may already be gone. Try again; Helm continues where it stopped.",
		deletePartial:
			"Part of your Helm data is already deleted, the rest is not. Try again; Helm continues where it stopped.",
		recentSignInNeeded:
			"Deleting needs a sign-in in the last 5 minutes. Sign in again, then choose Delete your Helm data.",
		signInAgain: "Sign in again",
		verifyTitle: "Confirm it's you",
		verifyBody:
			"We emailed a code to {email}. Enter it to delete your Helm data.",
		verifyWrong: "That code is not right. Enter the code from the email.",
		verifyConfirm: "Confirm",
		verifyFailed: "Helm could not confirm it's you. Please try again.",
		deletedTitle: "Your Helm data was deleted",
		restart: "Start again",
		deletedBody:
			"Your Helm data was deleted, here or on another device. Helm saves nothing until you start again, from this device or an agent. Start again with an empty Helm, or sign out.",
	},
};

type AccountMessages = typeof en;

const nl = {
	privacy: {
		title: "Privacy",
		link: "Privacybeleid",
		updated: "Bijgewerkt op 22 december 2026",
		back: "Terug",
		sections: [
			{
				title: "Wie we zijn",
				paragraphs: [
					"Helm wordt gemaakt door AppElent, de naam waaronder Eric Jansen apps maakt. AppElent is verantwoordelijk voor de persoonsgegevens die hier staan beschreven. Vragen over dit beleid of je gegevens: mail {email}.",
				],
			},
			{
				title: "Je account",
				paragraphs: [
					"Je logt in Helm in met je AppElent-account, dat alle apps van AppElent delen: je naam, je e-mailadres en de manier waarop je inlogt (een code per e-mail, Apple of Microsoft). Helm voegt een profiel toe met je naam, taal en tijdzone.",
				],
			},
			{
				title: "Wat Helm bewaart",
				paragraphs: [
					"Helm bewaart wat op je wacht en wat je ermee deed, om het je te tonen en je apparaten gelijk te houden:",
					"Items die agents en je bronnen voor je plaatsen (titel, vraag, uitleg, links en details), je antwoorden en notities, en een geschiedenis van wie wat deed.",
					"De diensten die je koppelt, zoals een issuetracker of een webhook, met hun tokens en geheimen, versleuteld. Helm toont daarvan alleen de laatste vier tekens. Bronnen lezen elke vijf minuten issues uit een gekoppelde tracker; routes en regels bepalen waar antwoorden heen gaan en wie namens jou mag antwoorden.",
					"Je instellingen en, voor elke iPhone waarop je inlogt, de naam, de push- en Live Activity-tokens en de publieke sleutel van de Face ID-bevestiging. De privésleutel verlaat de iPhone nooit.",
				],
			},
			{
				title: "Agents en gekoppelde diensten",
				paragraphs: [
					"Een agent die je via MCP koppelt, logt in met je AppElent-account en kan items lezen en plaatsen binnen de toegang die je geeft. Je antwoord gaat naar de agent die het vroeg, en naar de callbacks en diensten die je routes noemen. Die ontvangen wat je antwoordde, en hebben een eigen privacybeleid.",
				],
			},
			{
				title: "Diensten die we gebruiken",
				paragraphs: [
					"Deze dienstverleners verwerken gegevens namens ons, alleen om Helm te laten werken: Clerk (inloggen, VS), Convex (de database van Helm, in de EU: Ierland), Cloudflare (hosting van de web-app), Sentry (crash- en foutrapporten, VS: technische gegevens, nooit je e-mailadres of je naam; een probleemmelding die je stuurt bevat ook je bericht en een screenshot als je die toevoegt), Expo (het bouwen van de iPhone-app, het leveren van updates en het doorgeven van meldingen aan Apple: de sectienaam en de titel van het item, VS) en Apple (pushmeldingen en Live Activities op je iPhone).",
					"Doorgifte buiten de Europese Economische Ruimte gebeurt met passende waarborgen, zoals het EU-VS-gegevensprivacykader of de standaardcontractbepalingen van de Europese Commissie. We verkopen je gegevens niet, tonen geen advertenties en gebruiken je gegevens niet voor marketing of profilering.",
				],
			},
			{
				title: "Downloaden en verwijderen",
				paragraphs: [
					"Onder Instellingen, Account, download je alles wat Helm van je bewaart als JSON-bestand, zonder geheimen of tokens, en verwijder je je Helm-gegevens direct. Verwijderen vraagt om een inlog van de laatste vijf minuten. Je AppElent-account en je gegevens in andere apps blijven bestaan; die verwijder je in de app zelf of door {email} te mailen.",
					"We bewaren je gegevens zolang je Helm gebruikt. Na verwijderen onthoudt Helm alleen dat je account zijn gegevens verwijderde, en wanneer, zodat er niets meer wordt bewaard tot je opnieuw begint; opnieuw beginnen wist ook dat. Fout- en probleemmeldingen worden binnen 90 dagen verwijderd.",
					"Je hebt het recht je gegevens in te zien, te corrigeren, te verwijderen of te exporteren, de verwerking te beperken of er bezwaar tegen te maken, en je toestemming in te trekken. Voor elk ander verzoek mail je {email}; we reageren binnen een maand. Je kunt ook een klacht indienen bij de Autoriteit Persoonsgegevens of bij de toezichthouder in je eigen land.",
					"Helm is niet bedoeld voor kinderen jonger dan 16 jaar. Als we dit beleid wijzigen, passen we de datum bovenaan aan.",
				],
			},
		],
	},
	accountData: {
		title: "Je gegevens",
		exportRow: "Download je gegevens",
		exportHint:
			"Alles wat Helm van je bewaart, als JSON-bestand, zonder geheimen of tokens.",
		exporting: "Je bestand wordt gemaakt…",
		exportFailed:
			"Je gegevens konden niet worden gedownload. Probeer het opnieuw.",
		deleteRow: "Verwijder je Helm-gegevens",
		deleteHint:
			"Je AppElent-account blijft bestaan, net als je gegevens in andere apps.",
		confirmTitle: "Je Helm-gegevens verwijderen?",
		confirmBody:
			"Helm verwijdert je items, antwoorden, geschiedenis, verbindingen en hun geheimen, bronnen, routes, regels, instellingen en apparaten. Dit kan niet ongedaan worden gemaakt. Je AppElent-account blijft bestaan en agents die je koppelde houden daar toegang toe, maar Helm bewaart niets van hen of van je andere apparaten tot je kiest voor Opnieuw beginnen. Daarna word je uitgelogd.",
		confirm: "Verwijder alles",
		cancel: "Annuleer",
		deleting: "Bezig met verwijderen…",
		deleteFailed:
			"Helm kon niet bevestigen of het verwijderen klaar is: je Helm-gegevens kunnen al deels of helemaal weg zijn. Probeer het opnieuw; Helm gaat verder waar het stopte.",
		deletePartial:
			"Een deel van je Helm-gegevens is al verwijderd, de rest nog niet. Probeer het opnieuw; Helm gaat verder waar het stopte.",
		recentSignInNeeded:
			"Verwijderen vraagt om een inlog van de laatste 5 minuten. Log opnieuw in en kies dan Verwijder je Helm-gegevens.",
		signInAgain: "Opnieuw inloggen",
		verifyTitle: "Bevestig dat jij het bent",
		verifyBody:
			"We hebben een code gemaild naar {email}. Vul die in om je Helm-gegevens te verwijderen.",
		verifyWrong: "Die code klopt niet. Vul de code uit de e-mail in.",
		verifyConfirm: "Bevestig",
		verifyFailed:
			"Helm kon niet bevestigen dat jij het bent. Probeer het opnieuw.",
		deletedTitle: "Je Helm-gegevens zijn verwijderd",
		restart: "Opnieuw beginnen",
		deletedBody:
			"Je Helm-gegevens zijn verwijderd, hier of op een ander apparaat. Helm bewaart niets tot je opnieuw begint, ook niet van dit apparaat of van een agent. Begin opnieuw met een lege Helm, of log uit.",
	},
} satisfies AccountMessages;

export const account = { en, nl };
