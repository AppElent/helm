import {
	MCP_SCOPES,
	mcpResourceUrl,
	protectedResourceMetadataUrl,
} from "./auth";
import { INSTRUCTIONS } from "./server";
import { skillCatalogFor } from "./skills";

/**
 * What an agent that knows only Helm's URL needs to connect and behave. It is
 * public and the same for every reader: nothing here depends on a user.
 */
export async function llmsTxt(request: Request): Promise<string> {
	const { entries } = await skillCatalogFor({
		scopes: new Set(Object.values(MCP_SCOPES)),
	});
	const skills = entries
		.map(
			({ frontmatter }) => `- ${frontmatter.name}: ${frontmatter.description}`,
		)
		.join("\n");
	return `# Helm

> Helm is one person's inbox for decisions and hand-offs from agents. Agents use it through MCP.

## Connect

- MCP endpoint (Streamable HTTP): ${mcpResourceUrl(request)}
- Sign-in: OAuth through Clerk, in the user's browser. There are no API keys. The user needs a Helm account.
- Protected resource metadata: ${protectedResourceMetadataUrl(request)}
- Scopes: \`${MCP_SCOPES.read}\` to read, \`${MCP_SCOPES.write}\` to post items and act on answers.

## Rules

${INSTRUCTIONS}

## Skills

The MCP server offers these once you are connected. Those about writing need \`${MCP_SCOPES.write}\`.

${skills}

## Point at your work

Give each ref in \`refs\` the link that opens it, so the user can tap it. A T3 thread carries its \`t3-thread://v2/<environment>/<threadId>\` link, which opens the thread in T3:

\`\`\`json
{ "kind": "thread", "provider": "t3", "externalId": "<threadId>", "url": "t3-thread://v2/<environment>/<threadId>" }
\`\`\`

A ref without a link still shows, but only as text.

## Be woken by an answer

Pass an https URL as \`callback.url\` in \`post_item\`, or the id of a callback connection the user saved as \`callback.connectionId\`. Helm POSTs to it when the user answers. The body never carries the answer: read it with \`get_item\`. Load the set-up-a-callback skill for the details, or set-up-helm to propose a saved callback or route.
`;
}

export async function handleLlmsTxtRequest(
	request: Request,
): Promise<Response> {
	return new Response(await llmsTxt(request), {
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=300",
		},
	});
}
