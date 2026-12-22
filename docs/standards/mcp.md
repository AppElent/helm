---
type: standard
kind: capability
description: Read when adding or changing an MCP server, its tools, skills, elicitation, tasks, transport, or client authentication.
version: 5.0.0
applies_to: [web, backend]
---

# MCP server

MCP tools are thin, authenticated adapters over app domain services. [Setup](mcp/setup.md), [extensions](mcp/extensions.md), [verify](mcp/verify.md).

## Rules

- Domain services and permission checks stay in the app, tested without MCP.
- Each tool has an input schema, stable output, and declared permissions; narrow tasks, not arbitrary execution.
- Every call validates input and resolves identity before touching user data; unresolved identity or scope is denied. Domain operations repeat resource checks. A tool name is never authorization.
- Non-browser clients have no session cookie: define how they obtain and present credentials, with expiry and scope; OAuth for third-party access, else explicit internal access control.
- Remote endpoints share no per-request mutable state across users.
- Browser-reachable endpoints validate `Origin` against an explicit policy and protect sensitive tool discovery.
- Responses carry no provider errors or secrets, only validation and user-facing backend messages.
- stdio servers write only protocol to stdout, diagnostics to stderr.
- Create tools take a client idempotency key the backend enforces: same key and input returns the first result; other input fails.
- Shared data (group, household): every tool takes the scope ID from a `list_<scope>s` tool; membership is checked in tool and backend. Missing record, other scope, non-member scope: all answer "not found".
- **Default:** stateless Streamable HTTP on the app's `/mcp` route; Cloudflare Agents SDK only for durable sessions; stdio locally.
- **Default:** SDK 2.x (`@modelcontextprotocol/server`, revision `2026-07-28`) for skills, elicitation, or tasks.
- **Default:** short `instructions`: the app, account or shared-data rules, "IDs come from list tools".
- **Default:** annotate every tool truthfully. No delete tools; users delete in the app.
- **Default:** `get_current_user` returns ID, name, email, scopes, server time.
- **Default:** results are `structuredContent` plus that JSON as text.
- **Default:** a per-user [receipt helper](mcp/setup.md) enforces idempotency, keys prefixed `mcp:`; delete receipts with the account, exclude them from exports.

## OAuth with Clerk

- **Default:** the app's Clerk instance authorizes; scopes `<app>:read`, `<app>:write`. Register only tools the token's scopes allow.
- Verify JWTs locally: issuer, `RS256`, `aud` exactly the endpoint URL (rejects other apps), `sub`, and a string `client_id` (rejects session tokens). Every refusal gets the same `401` challenge.
- Pass the same token to Convex (`customJwt` provider): identity holds end to end. Convex enforces scopes too (token holders can call it directly): the [convex](convex.md) auth helper rejects OAuth identities lacking the needed scope, and from administration and account deletion. Public actions call it first; a [guard test](mcp/setup.md) catches bypasses.
- Clerk's production CNAMEs are DNS only; a proxied `accounts` fails sign-in (Cloudflare Error 1000).
- **Default:** DCR off; clients use CIMD, which Clerk enables only for an instance's first MCP server.
- On the shared instance, every CIMD client holds every scope in [the registry](mcp/clerk-scopes.json). A new app adds its scopes there and to every client; a new client gets them all after its first connect; then run `pnpm clerk-cimd` by hand ([check](mcp/clerk-cimd.md)).

## Extensions

- Skills hold no user data, secrets, or per-user content and grant no access: list one only with its tools' scopes ([skills](mcp/extensions.md#skills)). **Default:** workflows and domain rules ship as skills.
- Never ask for credentials; use OAuth. **Default:** before a write with inferred values, elicit when the client declares `elicitation.form`, else `instructions` say to confirm in chat.
- Optional tasks, only for work outlasting a request, keep state in the backend, owner-checked.
- Optional, experimental file uploads: pin the revision; check type and size server-side; never base64 arguments.
- **Default:** views (`@modelcontextprotocol/ext-apps`) for what people view; server-computed permissions, minimal CSP origins, writes through the host.

## Verify

Cover every [verify](mcp/verify.md) case, including a separate Claude.ai connection.
