import { createFileRoute } from "@tanstack/react-router";
import { handleHelmMcpRequest } from "../lib/mcp/handler";

/** The remote MCP endpoint for agents. */
export const Route = createFileRoute("/mcp")({
	server: {
		handlers: {
			GET: async ({ request }) => handleHelmMcpRequest(request),
			POST: async ({ request }) => handleHelmMcpRequest(request),
			DELETE: async ({ request }) => handleHelmMcpRequest(request),
			OPTIONS: async ({ request }) => handleHelmMcpRequest(request),
		},
	},
});
