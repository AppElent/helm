import { fmt } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import { SECTIONS, type Section } from "@helm/core/model";
import {
	completable,
	type McpServer,
	ResourceNotFoundError,
	ResourceTemplate,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { api } from "../../../convex/_generated/api";
import { reportMcpFault } from "./report";
import { agentShape, isNotFound, type ToolContext } from "./tools/define";
import { viewerProfile } from "./tools/profile";

/**
 * Resources, prompts and completions (data model v2.3). Every read here goes
 * through the same Convex queries as the tools, as the token's user, so a
 * resource or completion never shows what `list_open_items` would not.
 *
 * Resources are not subscribable: the endpoint is a stateless Worker with no
 * stream to push `resources/updated` on. An agent that waits for an answer
 * uses a task or an item callback (the wait-for-an-answer skill) instead.
 */

const COMPLETION_READ = 100;

async function openItems(context: ToolContext, section?: Section) {
	return await context.backend.query(api.items.listOpen, {
		section,
		limit: COMPLETION_READ,
	});
}

/** Open item ids that start with what was typed, or whose title holds it. */
export async function completeItemId(context: ToolContext, value: string) {
	const typed = value.toLowerCase();
	return (await openItems(context))
		.filter(
			(item) =>
				item.id.startsWith(value) || item.title.toLowerCase().includes(typed),
		)
		.map((item) => item.id);
}

export function completeSection(value: string) {
	return SECTIONS.filter((key) => key.startsWith(value.toLowerCase()));
}

export async function completeApp(context: ToolContext, value: string) {
	const typed = value.toLowerCase();
	const apps = new Set<string>();
	for (const item of await openItems(context))
		if (item.app?.toLowerCase().startsWith(typed)) apps.add(item.app);
	return [...apps].sort();
}

function json(uri: URL, value: unknown) {
	return {
		contents: [
			{
				uri: uri.href,
				mimeType: "application/json",
				text: JSON.stringify(agentShape(value)),
			},
		],
	};
}

/** A missing or someone else's item reads as "not found", like the tools. */
async function readOrNotFound<T>(uri: URL, read: () => Promise<T>) {
	try {
		return await read();
	} catch (error) {
		if (isNotFound(error)) throw new ResourceNotFoundError(uri.href);
		throw error;
	}
}

export function registerResources(server: McpServer, context: ToolContext) {
	server.registerResource(
		"inbox",
		"helm://inbox",
		{
			title: "Helm inbox",
			description:
				"Every open item waiting for the user, oldest wait first, as JSON.",
			mimeType: "application/json",
		},
		async (uri) => {
			const items = await context.backend.query(api.items.listOpen, {
				limit: 500,
			});
			return json(uri, { open: items.length, items });
		},
	);

	server.registerResource(
		"item",
		new ResourceTemplate("helm://item/{id}", {
			list: async () => ({
				resources: (await openItems(context)).map((item) => ({
					uri: `helm://item/${item.id}`,
					name: item.title,
					mimeType: "application/json",
				})),
			}),
			complete: { id: (value) => completeItemId(context, value) },
		}),
		{
			title: "Helm item",
			description:
				"One item with its current answer and how that answer's deliveries went, as JSON.",
			mimeType: "application/json",
		},
		async (uri, { id }) =>
			readOrNotFound(uri, async () =>
				json(
					uri,
					await context.backend.query(api.items.get, {
						itemId: String(id),
					}),
				),
			),
	);

	server.registerResource(
		"section",
		new ResourceTemplate("helm://section/{key}", {
			list: async () => ({
				resources: SECTIONS.map((key) => ({
					uri: `helm://section/${key}`,
					name: MESSAGES.en.sections[key],
					mimeType: "application/json",
				})),
			}),
			complete: { key: (value) => completeSection(value) },
		}),
		{
			title: "Helm section",
			description: "The open items in one section, as JSON.",
			mimeType: "application/json",
		},
		async (uri, { key }) => {
			const section = SECTIONS.find((s) => s === String(key));
			if (!section) throw new ResourceNotFoundError(uri.href);
			const items = await openItems(context, section);
			return json(uri, { section, open: items.length, items });
		},
	);
}

async function promptLocale(context: ToolContext) {
	try {
		return (await viewerProfile(context)).locale;
	} catch (error) {
		reportMcpFault(error, "prompts");
		return "en";
	}
}

function userText(text: string) {
	return {
		messages: [
			{ role: "user" as const, content: { type: "text" as const, text } },
		],
	};
}

/**
 * Prompts in the user's Helm language. Only a `prompts/*` request reads the
 * profile for it; every other request (completions too) registers them in
 * English, which no client shows. Clients list prompts on every connect, so
 * a failed profile read falls back to English instead of failing the whole
 * request (APP-2159).
 */
export async function registerPrompts(server: McpServer, context: ToolContext) {
	const locale = context.method?.startsWith("prompts/")
		? await promptLocale(context)
		: "en";
	const m = MESSAGES[locale].mcpPrompts;

	server.registerPrompt(
		"whats-open",
		{ title: m.whatsOpen.title, description: m.whatsOpen.description },
		() => userText(m.whatsOpen.text),
	);

	server.registerPrompt(
		"summarize-item",
		{
			title: m.summarizeItem.title,
			description: m.summarizeItem.description,
			argsSchema: z.object({
				itemId: completable(z.string().min(1), (value) =>
					completeItemId(context, value),
				),
			}),
		},
		({ itemId }) => userText(fmt(m.summarizeItem.text, { itemId })),
	);

	server.registerPrompt(
		"propose-decision",
		{
			title: m.proposeDecision.title,
			description: m.proposeDecision.description,
			argsSchema: z.object({
				app: completable(z.string().max(60), (value) =>
					completeApp(context, value),
				).optional(),
			}),
		},
		({ app }) =>
			userText(
				m.proposeDecision.text +
					(app ? fmt(m.proposeDecision.app, { app }) : ""),
			),
	);
}
