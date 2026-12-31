import { McpServer } from "@modelcontextprotocol/server";
import { skillCatalogFor } from "./skills";
import { registerPrompts, registerResources } from "./surface";
import { registerTasks } from "./tasks";
import { accountTools } from "./tools/account";
import {
	type AnyToolDefinition,
	registerTools,
	type ToolContext,
} from "./tools/define";
import { elicitTools } from "./tools/elicit";
import { itemTools } from "./tools/items";
import { setupTools } from "./tools/setup";
import { viewTools } from "./tools/views";
import { registerViewResources } from "./views/resources";

export const HELM_MCP_TOOLS: readonly AnyToolDefinition[] = [
	...accountTools,
	...itemTools,
	...setupTools,
	...viewTools,
	...elicitTools,
];

/**
 * Only what every request needs. Workflows and the rules for a good item are
 * skills (`./skills/`), which clients load only when a request matches.
 */
export const INSTRUCTIONS = `Helm shows the user only what is waiting for them: decisions and hand-offs from agents, across apps.
- Post a question with post_item instead of waiting in chat when the user is not at the keyboard; pass a stable dedupeKey so a retry does not post twice.
- Answer on the user's behalf only with answer_for_user, only where their rule allows it, and give a reason. Never answer your own question.
- Read answers to your items with list_answers or get_item, act on them, then report back with ack_answer. A note the user sent without an answer comes in notes: respond in the item, then ack_note.
- When the user is here, show an item with show_item (or ask it with ask_item where the client can ask) and what is open with show_inbox; the user answers on the card.
- For merge, release, design, datamodel, setup, rule review and Claude Code plan and permission prompts, users make their own picks in Helm. Propose callbacks and routes with propose_setup. Never ask for secrets.
- IDs come from Helm's tools; never invent them. "Not found" covers both a missing item and one that is not the user's.
- Workflows and rules are this server's skills: where the client offers them, load the one that matches the request.`;

export async function createHelmMcpServer(
	context: ToolContext,
): Promise<McpServer> {
	const site = new URL(context.endpointUrl).origin;
	const server = new McpServer(
		{
			name: "helm",
			title: "Helm",
			version: "1.0.0",
			websiteUrl: site,
		},
		{
			instructions: INSTRUCTIONS,
			extensions: [await skillCatalogFor(context.access)],
		},
	);
	registerTools(server, HELM_MCP_TOOLS, context);
	registerTasks(server, context);
	registerViewResources(server, context);
	registerResources(server, context);
	await registerPrompts(server, context);
	return server;
}
