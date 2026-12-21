import type { ConnectionKind, RouteActionType } from "../model.ts";

/**
 * The MCP views (designs/helm_final.md "MCP views", boards M1–M6), the MCP
 * prompts and the elicitation form. Section names, "Waarom jij" and the
 * other shared words come from the inbox and item areas.
 */
const en = {
	mcpViews: {
		eyebrow: "Helm · {section}",
		waitChip: "waiting {age}",
		blocksWork: "blocks work",
		pick: "Pick",
		openInHelm: "Open in Helm ↗",
		openHelm: "Open Helm ↗",
		postedBy: "Posted by {agent}",
		behalf: "on your behalf",
		delegateChoice: "{agent} chose {choice}",
		delegateRule: "rule {rule}",
		delegateReason: "Reason: {reason}",
		ruleDeleted: "rule deleted",
		appOnly: {
			ruleReview: "Review this rule in the Helm app.",
			prompt: "You give permission in the Helm app.",
			merge:
				"Merging needs Face ID or a fresh sign-in, so you answer this one in Helm.",
			release:
				"Releasing needs Face ID or a fresh sign-in, so you answer this one in Helm.",
			design: "You review a design or data model full screen in Helm.",
			setup: "You approve setup in the Helm app.",
		},
		readOnly: "This connection can only read. Answer in Helm.",
		undoWindow: "Sending in {seconds}s",
		sending: "Sending…",
		sent: "Sent: {actions}",
		sentNoRoute: "Sent. The agent fetches the answer from Helm.",
		answeredElsewhere: "Already answered in Helm at {time} ({choice}).",
		withdrawn: "The agent withdrew this question.",
		closed: "This question is closed.",
		notSentTitle: "Not sent.",
		notSentBody: "Helm could not be reached. Your choice and note are kept.",
		changed: "This item changed. Look at it again and pick.",
		loading: "Loading from Helm…",
		failed: "Helm could not show this. Try again in a moment.",
		inbox: {
			updated: "updated {time}",
			more: "+ {count} more",
			unsure: "{count} unsure",
			footer: "Tap an item for its card",
			empty: "Nothing is waiting on you.",
			back: "← Inbox · {section}",
		},
		connections: {
			allConnected: "All connected",
			attention: {
				one: "{count} connection needs attention",
				other: "{count} connections need attention",
			},
			agents: "Agents via MCP",
			lastPosted: "last posted {time}",
			lastUsed: "last used {time}",
			never: "not used yet",
			connected: "Connected",
			error: "Error",
			revoked: "Revoked",
			active: "Active",
			none: "No connections yet.",
			footer: "Fix it in Helm",
		},
		kinds: {
			issues: "Issues",
			code: "Code",
			errors: "Errors",
			callback: "Callbacks",
		} satisfies Record<ConnectionKind, string>,
		actions: {
			"issue.comment": "comment on the issue",
			"issue.label": "issue label",
			"issue.state": "issue state",
			"error.status": "error status",
			"callback.notify": "callback",
		} satisfies Record<RouteActionType, string>,
		modelContext: "{user} answered {id}: {choice}.",
		modelContextNote: "{user} answered {id}: {choice}. Note: {note}",
		you: "The user",
	},
	mcpPrompts: {
		whatsOpen: {
			title: "What is open for me",
			description:
				"Summarise what is waiting for you in Helm, oldest and blocking first.",
			text: "Use Helm to tell me what is waiting for me. Call show_inbox (or list_open_items when you cannot show views) and summarise per section, oldest and blocking items first. Write in English and keep it short.",
		},
		summarizeItem: {
			title: "Summarise this item",
			description: "Summarise one Helm item and what each answer would do.",
			text: "Read Helm item {itemId} with get_item. Summarise in English, in a few lines: what is asked, why it needs me, what each option does, and the agent's recommendation. Then show it with show_item.",
		},
		proposeDecision: {
			title: "Propose a decision",
			description: "Turn what we discussed into a Helm item, ready to post.",
			text: "Turn what we just discussed into one Helm decision. Follow the post-a-decision skill: one clear question, options with their consequence, a recommendation, why it needs me, and refs. Write it in English. Show me the draft first and post it with post_item only after I agree.",
			app: " It is about the app {app}.",
		},
	},
	mcpElicit: {
		answer: "Answer",
		note: "Note for the agent (optional)",
		recommended: "{label} (recommended)",
	},
};

export type McpMessages = typeof en;

const nl = {
	mcpViews: {
		eyebrow: "Helm · {section}",
		waitChip: "wacht {age}",
		blocksWork: "blokkeert werk",
		pick: "Kies",
		openInHelm: "Open in Helm ↗",
		openHelm: "Open Helm ↗",
		postedBy: "Gepost door {agent}",
		behalf: "namens jou",
		delegateChoice: "{agent} koos {choice}",
		delegateRule: "regel {rule}",
		delegateReason: "Reden: {reason}",
		ruleDeleted: "regel verwijderd",
		appOnly: {
			ruleReview: "Beoordeel deze regel in de Helm-app.",
			prompt: "Toestemming geef je in de Helm-app.",
			merge:
				"Mergen en uitrollen vragen Face ID of opnieuw inloggen; dit beantwoord je in Helm.",
			release:
				"Mergen en uitrollen vragen Face ID of opnieuw inloggen; dit beantwoord je in Helm.",
			design: "Een ontwerp of datamodel bekijk je op het volle scherm in Helm.",
			setup: "Instellen keur je goed in de Helm-app.",
		},
		readOnly: "Deze verbinding mag alleen lezen. Beantwoord dit in Helm.",
		undoWindow: "Versturen over {seconds}s",
		sending: "Versturen…",
		sent: "Verstuurd: {actions}",
		sentNoRoute: "Verstuurd. De agent haalt het antwoord op bij Helm.",
		answeredElsewhere: "Al beantwoord in Helm om {time} ({choice}).",
		withdrawn: "De agent heeft deze vraag ingetrokken.",
		closed: "Deze vraag is gesloten.",
		notSentTitle: "Niet verstuurd.",
		notSentBody:
			"Helm was niet bereikbaar. Je keuze en notitie staan nog klaar.",
		changed: "Dit item is veranderd. Bekijk het opnieuw en kies.",
		loading: "Laden uit Helm…",
		failed: "Helm kon dit niet tonen. Probeer het zo opnieuw.",
		inbox: {
			updated: "bijgewerkt {time}",
			more: "+ {count} meer",
			unsure: "{count} twijfel",
			footer: "Tik op een item voor de kaart",
			empty: "Niets wacht op jou.",
			back: "← Inbox · {section}",
		},
		connections: {
			allConnected: "Alles verbonden",
			attention: {
				one: "{count} verbinding heeft aandacht nodig",
				other: "{count} verbindingen hebben aandacht nodig",
			},
			agents: "Agents via MCP",
			lastPosted: "laatst gepost {time}",
			lastUsed: "laatst gebruikt {time}",
			never: "nog niet gebruikt",
			connected: "Verbonden",
			error: "Fout",
			revoked: "Ingetrokken",
			active: "Actief",
			none: "Nog geen verbindingen.",
			footer: "Herstellen kan alleen in Helm",
		},
		kinds: {
			issues: "Issues",
			code: "Code",
			errors: "Fouten",
			callback: "Callbacks",
		},
		actions: {
			"issue.comment": "opmerking op het issue",
			"issue.label": "issuelabel",
			"issue.state": "issuestatus",
			"error.status": "foutstatus",
			"callback.notify": "callback",
		},
		modelContext: "{user} beantwoordde {id}: {choice}.",
		modelContextNote: "{user} beantwoordde {id}: {choice}. Notitie: {note}",
		you: "De gebruiker",
	},
	mcpPrompts: {
		whatsOpen: {
			title: "Wat staat er voor me open",
			description:
				"Vat samen wat er in Helm op je wacht, oudste en blokkerende eerst.",
			text: "Vertel me met Helm wat er op me wacht. Roep show_inbox aan (of list_open_items als je geen views kunt tonen) en vat het per sectie samen, oudste en blokkerende items eerst. Schrijf in het Nederlands en houd het kort.",
		},
		summarizeItem: {
			title: "Vat dit item samen",
			description: "Vat een Helm-item samen en wat elk antwoord zou doen.",
			text: "Lees Helm-item {itemId} met get_item. Vat het in het Nederlands in een paar regels samen: wat er gevraagd wordt, waarom het mij nodig heeft, wat elke optie doet en wat de agent aanraadt. Toon het daarna met show_item.",
		},
		proposeDecision: {
			title: "Stel een besluit voor",
			description:
				"Maak van wat we bespraken een Helm-item, klaar om te posten.",
			text: "Maak van wat we net bespraken één Helm-besluit. Volg de skill post-a-decision: één duidelijke vraag, opties met hun gevolg, een advies, waarom het mij nodig heeft, en refs. Schrijf het in het Nederlands. Laat me eerst het concept zien en post het pas met post_item als ik akkoord ben.",
			app: " Het gaat over de app {app}.",
		},
	},
	mcpElicit: {
		answer: "Antwoord",
		note: "Notitie voor de agent (mag leeg)",
		recommended: "{label} (advies)",
	},
} satisfies typeof en;

export const mcp = { en, nl };
