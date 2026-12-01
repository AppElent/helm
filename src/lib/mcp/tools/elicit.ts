import { fmt } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import { isAppOnlyKind } from "@helm/core/model";
import {
	acceptedContent,
	inputRequired,
	inputResponse,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { defineTool, supportsFormElicitation } from "./define";
import { itemUrl, viewerProfile } from "./profile";
import { itemCard, itemIdInput } from "./views";

/**
 * Elicitation (MCP 2026-07-28, multi-round-trip): `ask_item` answers
 * `input_required` with the item's question as a form; the client asks the
 * user and retries the same call with their answer. The key names the item
 * and its version, so an answer never counts for another item or version.
 */
function answerKey(itemId: string, itemVersion: number) {
	return `answer-${itemId}-${itemVersion}`;
}

const answerForm = z.object({
	choice: z.string().min(1),
	note: z.string().max(4000).optional(),
});

export const elicitTools = [
	defineTool({
		name: "ask_item",
		title: "Ask item in chat",
		description:
			"Ask the user one open Helm item's question right here, as a form, when this client can ask the user (form elicitation). The user's pick is stored as their answer in Helm, as if they answered in the app. Not for merge, release, design or datamodel items (answered in Helm), and nothing is asked when the client cannot: then use show_item.",
		access: "write",
		input: { itemId: itemIdInput },
		async run({ itemId }, context, request) {
			const id = itemId as Id<"items">;
			const found = await context.backend.query(api.items.get, {
				itemId: id,
			});
			const { item } = found;
			const url = itemUrl(context, item.id);
			if (item.status !== "open")
				return {
					asked: false,
					reason: "closed",
					message: `This item is ${item.status}; nothing to ask.`,
					card: await itemCard(context, found),
				};
			if (isAppOnlyKind(item.kind))
				return {
					asked: false,
					reason: "openInHelm",
					message: `${MESSAGES.en.serverErrors.openInHelm} ${url}`,
				};
			if (item.options.length === 0)
				return {
					asked: false,
					reason: "noOptions",
					message: `This item has no options to pick from. ${url}`,
				};
			if (!supportsFormElicitation(request))
				return {
					asked: false,
					reason: "unsupported",
					message:
						"This client cannot ask the user a form. Call show_item to show the card, or point the user to Helm.",
					url,
				};
			const key = answerKey(item.id, item.updatedAt);
			const response = inputResponse(request?.mcpReq.inputResponses, key);
			if (response.kind === "missing") {
				const { locale } = await viewerProfile(context);
				const m = MESSAGES[locale].mcpElicit;
				return inputRequired({
					inputRequests: {
						[key]: inputRequired.elicit({
							mode: "form",
							message: [item.title, item.question, item.why]
								.filter(Boolean)
								.join("\n\n"),
							requestedSchema: {
								type: "object",
								properties: {
									choice: {
										type: "string",
										title: m.answer,
										oneOf: item.options.map((option, index) => ({
											const: String(index),
											title:
												(index === item.recommended
													? fmt(m.recommended, { label: option.label })
													: option.label) +
												(option.consequence ? ` — ${option.consequence}` : ""),
										})),
										...(item.recommended !== undefined
											? { default: String(item.recommended) }
											: {}),
									},
									note: { type: "string", title: m.note, maxLength: 4000 },
								},
								required: ["choice"],
							},
						}),
					},
				});
			}
			const accepted = acceptedContent(
				request?.mcpReq.inputResponses,
				key,
				answerForm,
			);
			const choiceIndex = accepted ? Number(accepted.choice) : Number.NaN;
			if (!accepted || !item.options[choiceIndex])
				return {
					asked: true,
					answered: false,
					message: "Not answered: the user closed the question.",
				};
			// The same Convex answer as the app and the views.
			await context.backend.mutation(api.items.answer, {
				itemId: id,
				choiceIndex,
				itemVersion: item.updatedAt,
				comment: accepted.note?.trim() || undefined,
				via: "elicitation",
			});
			// The answer is stored; the pick is the option the form showed.
			const choice = item.options[choiceIndex]?.label;
			return {
				asked: true,
				answered: true,
				choice,
				message: `The user answered: ${choice}. Helm delivers it like any answer.`,
			};
		},
	}),
];
