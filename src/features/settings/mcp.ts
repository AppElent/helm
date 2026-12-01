/** Helm's MCP endpoint, which agents add as a server (APP-1048 serves it). */
export function mcpAddress(): string {
	const origin =
		typeof location === "undefined"
			? "https://helm.appelent.nl"
			: location.origin;
	return `${origin}/mcp`;
}
