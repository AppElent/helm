import { getUiCapability } from "@modelcontextprotocol/ext-apps/server";
import {
	CLIENT_CAPABILITIES_META_KEY,
	type ClientCapabilities,
	createMcpHandler,
	isLegacyRequest,
	type McpServer,
	readRequestBody,
	WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { ConvexHttpClient } from "convex/browser";
import {
	authChallenge,
	clerkIssuer,
	createClerkTokenVerifier,
	MCP_SCOPES,
	type McpAccess,
	type McpTokenVerifier,
	mcpResourceUrl,
	parseBearerToken,
} from "./auth";
import { reportMcpFault } from "./report";
import { createHelmMcpServer } from "./server";
import type { HelmBackend } from "./tools/define";

/** Items are text: a megabyte is far more than the largest post_item. */
export const MAX_REQUEST_BODY_BYTES = 1024 * 1024;

export type HelmMcpOptions = {
	issuer?: string;
	verifyToken?: McpTokenVerifier;
	createBackend?: (token: string) => HelmBackend;
	fetchUserInfo?: (
		access: McpAccess,
	) => Promise<Record<string, unknown> | undefined>;
	now?: () => Date;
};

/** Browser origins allowed to call the endpoint; server-side clients send none. */
const ALLOWED_ORIGINS = new Set([
	"https://claude.ai",
	"https://claude.com",
	"https://chatgpt.com",
]);

export function isAllowedOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");
	if (!origin) return true;
	const self = new URL(request.url);
	if (origin === self.origin || ALLOWED_ORIGINS.has(origin)) return true;
	let parsed: URL;
	try {
		parsed = new URL(origin);
	} catch {
		return false;
	}
	const local = (host: string) => host === "localhost" || host === "127.0.0.1";
	// Local browser tools (MCP Inspector) may reach a local dev server only.
	return local(self.hostname) && local(parsed.hostname);
}

export function corsHeaders(request: Request): Headers {
	const headers = new Headers({ Vary: "Origin" });
	const origin = request.headers.get("origin");
	if (origin && isAllowedOrigin(request)) {
		headers.set("Access-Control-Allow-Origin", origin);
		headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
		headers.set(
			"Access-Control-Allow-Headers",
			"Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Method, Mcp-Name",
		);
		headers.set(
			"Access-Control-Expose-Headers",
			"WWW-Authenticate, Mcp-Protocol-Version",
		);
	}
	return headers;
}

function withHeaders(response: Response, extra: Headers): Response {
	const headers = new Headers(response.headers);
	for (const [key, value] of extra) headers.set(key, value);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

function jsonError(
	request: Request,
	status: number,
	error: string,
	description: string,
	headers: Record<string, string> = {},
) {
	const response = Response.json(
		{ error, error_description: description },
		{ status, headers },
	);
	return withHeaders(response, corsHeaders(request));
}

function convexUrl(): string {
	const url = import.meta.env.VITE_CONVEX_URL;
	if (!url) throw new Error("missing env var VITE_CONVEX_URL");
	return url;
}

/**
 * Helm's remote MCP endpoint: checks the caller's Clerk OAuth token for this
 * resource and a Helm scope, then runs a stateless MCP server whose tools call
 * Convex with that same token. Convex decides what the token may do.
 */
export async function handleHelmMcpRequest(
	request: Request,
	options: HelmMcpOptions = {},
): Promise<Response> {
	if (!isAllowedOrigin(request)) {
		return jsonError(request, 403, "forbidden", "Origin not allowed.");
	}
	if (request.method === "OPTIONS") {
		return new Response(null, { status: 204, headers: corsHeaders(request) });
	}
	if (request.method !== "POST") {
		// Stateless server: no standalone SSE stream and no sessions to delete.
		return jsonError(
			request,
			405,
			"method_not_allowed",
			"Use POST for MCP requests.",
			{ Allow: "POST, OPTIONS" },
		);
	}

	const token = parseBearerToken(request.headers.get("authorization"));
	const issuer = options.issuer ?? clerkIssuer();
	const verify = options.verifyToken ?? createClerkTokenVerifier(issuer);
	const access = token
		? await verify(token, mcpResourceUrl(request))
		: undefined;
	if (!access) {
		return jsonError(
			request,
			401,
			token ? "invalid_token" : "unauthorized",
			"Sign in to Helm to use this MCP server.",
			{
				"WWW-Authenticate": authChallenge(
					request,
					token ? "invalid_token" : undefined,
				),
			},
		);
	}
	if (
		!access.scopes.has(MCP_SCOPES.read) &&
		!access.scopes.has(MCP_SCOPES.write)
	) {
		return jsonError(
			request,
			403,
			"insufficient_scope",
			`Grant ${MCP_SCOPES.read} or ${MCP_SCOPES.write} to use Helm.`,
			{ "WWW-Authenticate": authChallenge(request, "insufficient_scope") },
		);
	}

	const backend =
		options.createBackend?.(access.token) ?? convexBackend(access.token);
	// The body is read once, under the SDK's own bound, and handed on parsed.
	const body = await readBody(request);
	if (body.tooLarge) {
		return withHeaders(
			Response.json(
				{
					jsonrpc: "2.0",
					id: null,
					error: { code: -32600, message: "Request body too large" },
				},
				{ status: 413 },
			),
			corsHeaders(request),
		);
	}
	const { parsedBody } = body;
	const factory = () =>
		createHelmMcpServer({
			backend,
			access,
			endpointUrl: mcpResourceUrl(request),
			now: options.now ?? (() => new Date()),
			method: methodOf(parsedBody),
			viewHost: viewHostOf(parsedBody),
			userInfo: () =>
				(options.fetchUserInfo ?? ((a) => fetchUserInfo(issuer, a)))(access),
		});
	let response: Response;
	try {
		response = await serve(request, parsedBody, factory);
	} catch (error) {
		// Building the server threw (APP-2159): Sentry gets the fault once,
		// and the client a JSON-RPC error it can read instead of an HTTP 500.
		// A notification expects no answer: it is accepted with an empty 202.
		reportMcpFault(error, "request");
		response = isRequest(parsedBody)
			? Response.json({
					jsonrpc: "2.0",
					id: (parsedBody as { id: string | number }).id,
					error: { code: -32603, message: "Helm is unavailable right now." },
				})
			: new Response(null, { status: 202 });
	}
	return withHeaders(response, corsHeaders(request));
}

/**
 * 2025-era clients get the stateless JSON transport; 2026-07-28 clients
 * (per-request envelope) get the SDK's handler, where skills live. The SDK
 * builds the server only for a request it accepts, and turns a failure to
 * build it into its own HTTP 500: that failure is thrown here instead.
 */
async function serve(
	request: Request,
	parsedBody: unknown,
	factory: () => Promise<McpServer>,
): Promise<Response> {
	if (await isLegacyRequest(request, parsedBody)) {
		const server = await factory();
		const transport = new WebStandardStreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
			maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
		});
		await server.connect(transport);
		return await transport.handleRequest(request, { parsedBody });
	}
	let failure: { error: unknown } | undefined;
	const guarded = async () => {
		try {
			return await factory();
		} catch (error) {
			failure = { error };
			throw error;
		}
	};
	const response = await createMcpHandler(guarded, {
		legacy: "reject",
		maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
	}).fetch(request, { parsedBody });
	if (failure) throw failure.error;
	return response;
}

/** A JSON-RPC request, which has an id; a notification has none. */
function isRequest(body: unknown): boolean {
	if (typeof body !== "object" || body === null || Array.isArray(body))
		return false;
	const id = (body as { id?: unknown }).id;
	return typeof id === "string" || typeof id === "number";
}

/**
 * A POST body, read at most once and at most `MAX_REQUEST_BODY_BYTES`, the
 * same bound the SDK is given. Not JSON: no parsed body, and the SDK reads
 * the request and answers the error itself.
 */
async function readBody(
	request: Request,
): Promise<{ tooLarge: true } | { tooLarge: false; parsedBody?: unknown }> {
	if (!request.body) return { tooLarge: false };
	const read = await readRequestBody(request.clone(), MAX_REQUEST_BODY_BYTES);
	if (read.tooLarge) return { tooLarge: true };
	try {
		return { tooLarge: false, parsedBody: JSON.parse(read.text) };
	} catch {
		return { tooLarge: false };
	}
}

function methodOf(body: unknown): string | undefined {
	if (typeof body !== "object" || body === null || Array.isArray(body))
		return undefined;
	const method = (body as { method?: unknown }).method;
	return typeof method === "string" ? method : undefined;
}

/**
 * On 2026-07-28 every request carries the client's capabilities. A client
 * that lists them without the MCP Apps extension shows no views.
 */
function viewHostOf(body: unknown): boolean | undefined {
	if (typeof body !== "object" || body === null || Array.isArray(body))
		return undefined;
	const meta = (body as { params?: { _meta?: Record<string, unknown> } }).params
		?._meta;
	const capabilities = meta?.[CLIENT_CAPABILITIES_META_KEY] as
		| ClientCapabilities
		| undefined;
	if (!capabilities) return undefined;
	return getUiCapability(capabilities) !== undefined;
}

function convexBackend(token: string): HelmBackend {
	const client = new ConvexHttpClient(convexUrl());
	client.setAuth(token);
	return client;
}

async function fetchUserInfo(issuer: string, access: McpAccess) {
	const response = await fetch(new URL("/oauth/userinfo", issuer), {
		headers: { Authorization: `Bearer ${access.token}` },
	});
	if (!response.ok) return undefined;
	return (await response.json()) as Record<string, unknown>;
}
