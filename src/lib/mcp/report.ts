import * as Sentry from "@sentry/cloudflare";

/**
 * A fault in the MCP endpoint, sent to Sentry once. The Worker records no
 * console output (`withoutConsole`), so a `console.error` alone never reaches
 * Sentry. `where` names the step that failed; `tool` the tool, when one ran.
 * The event goes through the Worker's `beforeSend` redaction like any other.
 */
export function reportMcpFault(
	error: unknown,
	where: "tool" | "prompts" | "request",
	tool?: string,
) {
	console.error(`Helm MCP ${where} failed`, error);
	Sentry.captureException(error, {
		tags: { mcp_step: where, ...(tool ? { mcp_tool: tool } : {}) },
	});
}
