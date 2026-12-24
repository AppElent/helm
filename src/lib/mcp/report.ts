import * as Sentry from "@sentry/cloudflare";
import { ConvexError } from "convex/values";

/**
 * A fault in the MCP endpoint, sent to Sentry once. The Worker records no
 * console output (`withoutConsole`), so a `console.error` alone never reaches
 * Sentry. `where` names the step that failed; `tool` the tool, when one ran.
 * Helm's own refusals (`ConvexError`) are answers, not faults: never sent.
 */
export function reportMcpFault(
	error: unknown,
	where: "tool" | "prompts" | "request",
	tool?: string,
) {
	if (error instanceof ConvexError) return;
	const fault = safeFault(error, where);
	console.error(fault);
	Sentry.captureException(fault, {
		tags: { mcp_step: where, ...(tool ? { mcp_tool: tool } : {}) },
	});
}

/**
 * The fault without its message: Convex's HTTP client puts a failed
 * response's whole body in it, which can hold the user's items. What stays is
 * the error's name, the Convex request id to find the logs by, and the stack
 * frames after the whole message, which can span lines.
 */
export function safeFault(error: unknown, where: string): Error {
	const name = error instanceof Error ? error.name : typeof error;
	const text = error instanceof Error ? error.message : "";
	const requestId = /\[Request ID: ([0-9a-f]+)\]/.exec(text)?.[1];
	const safe = new Error(
		`Helm MCP ${where} failed (${name}${requestId ? `, Convex request ${requestId}` : ""})`,
	);
	safe.name = name;
	safe.stack = `${name}: ${safe.message}\n${framesOf(error)}`;
	return safe;
}

/**
 * The frames of a V8 stack: what follows the `name: message` header. The
 * header is cut as a whole, so a message line that looks like a frame goes
 * with it. A stack that does not start with its header keeps no frames.
 */
function framesOf(error: unknown): string {
	if (!(error instanceof Error) || !error.stack) return "";
	const header = error.message ? `${error.name}: ${error.message}` : error.name;
	if (!error.stack.startsWith(header)) return "";
	return error.stack
		.slice(header.length)
		.split("\n")
		.filter((line) => /^\s+at /.test(line))
		.join("\n");
}
