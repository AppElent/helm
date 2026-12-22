---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, backend]
description: Test cases every MCP server covers before merge.
---

# MCP verification

Cases for the [MCP standard](../mcp.md).

- Domain: success, invalid input, unauthorized resource, stable result, failure response.
- Token verifier: another audience, another issuer, expired, signed by another key, no string `client_id`, and a valid token with its scopes. Each refusal gets the endpoint's `401` challenge.
- Protocol: initialize, `tools/list` per scope, `tools/call`, unknown tool, invalid arguments, missing or expired credentials, wrong audience, insufficient scope.
- Idempotency: the same key twice returns one record; the same key with other input fails.
- Shared data: a scope the caller is not in reads as "not found" for every tool.
- Views: a component test per writing view: success, retry with the same key, read-only state.
- Skills: `skills/list` per scope (a read-only token lists no write skill; `skills/get` and `resources/read` of one answer `-32602`), digests match served bytes, and `instructions` name no workflow a skill owns.
- Elicitation: a client declaring `elicitation.form` gets `input_required` and writes once after accept, nothing after decline; a client without it writes on the first call.
- Tasks: a task survives a new connection; a malformed, unknown or other user's ID answers `-32602` "Task not found".
- End to end: a CIMD sign-in with PKCE and consent against the deployed endpoint, then a real client (`claude mcp add --transport http <name> <url>`, then `/mcp`) calls a read and a write tool. Connect Claude.ai separately: it uses its own client, callback and Anthropic's servers.
