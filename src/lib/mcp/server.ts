import { McpServer } from "@modelcontextprotocol/server";
import { skillCatalogFor } from "./skills";
import { accountTools } from "./tools/account";
import {
	type AnyToolDefinition,
	registerTools,
	type ToolContext,
} from "./tools/define";
import { itemTools } from "./tools/items";

export const HELM_MCP_TOOLS: readonly AnyToolDefinition[] = [
	...accountTools,
	...itemTools,
];

/**
 * Only what every request needs. Workflows and the rules for a good item are
 * skills (`./skills/`), which clients load only when a request matches.
 */
export const INSTRUCTIONS = `Helm shows the user only what is waiting for them: decisions and hand-offs from agents, across apps.
- Post a question with post_item instead of waiting in chat when the user is not at the keyboard; pass a stable dedupeKey so a retry does not post twice.
- Never decide on the user's behalf: read answers with list_answers or get_item, act on them, then report back with ack_answer.
- Merge, release, design and datamodel items are answered only in the Helm app.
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
		{ instructions: INSTRUCTIONS },
	);
	registerTools(server, HELM_MCP_TOOLS, context);
	(await skillCatalogFor(context.access)).attach(server);
	return server;
}
