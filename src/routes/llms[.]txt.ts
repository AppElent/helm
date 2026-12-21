import { createFileRoute } from "@tanstack/react-router";
import { handleLlmsTxtRequest } from "../lib/mcp/llmsTxt";

/** How an agent that knows only this URL connects to Helm. */
export const Route = createFileRoute("/llms.txt")({
	server: {
		handlers: {
			GET: async ({ request }) => handleLlmsTxtRequest(request),
		},
	},
});
