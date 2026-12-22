---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, backend]
description: Steps to build a remote MCP endpoint with Clerk OAuth and Convex scope enforcement.
---

# MCP server setup

Steps for the [MCP standard](../mcp.md).

## Server

1. Mount `/mcp` in the app, keeping normal routing, bindings and error handling. Build a new server and transport per request, after authorization. Stateless transport: no session ID, JSON responses, POST only; GET and DELETE answer `405`.
2. On SDK 2.x, serve through `createMcpHandler` with one server factory, so 2026 clients and the stateless 2025 fallback get the same tools.
3. Exclude `/mcp` and `/.well-known/` from service-worker navigation fallbacks.
4. Annotations: reads set `readOnlyHint`; writes set `destructiveHint: false` and `idempotentHint` truthfully.
5. Creates go through one backend helper storing a per-user receipt (key, table, record ID). It requires the key for OAuth identities, replays the first result, rejects the key for another table, and re-creates a deleted record. Prefix keys with `mcp:` so they cannot collide with app operation IDs.
6. Local servers: document the launch command and env var names.
7. Document the endpoint, how each client connects, Clerk and backend setup per environment, tools with required scopes, and limitations.

## OAuth with Clerk

1. Serve RFC 9728 metadata at `/.well-known/oauth-protected-resource/mcp`: `resource` = endpoint URL, `authorization_servers` = the Clerk issuer (Frontend API), both scopes in `scopes_supported`. Relay Clerk's `/.well-known/oauth-authorization-server` from the app origin.
2. No valid token: `401` with `WWW-Authenticate: Bearer resource_metadata="<metadata URL>", scope="<scopes>"`. Token without either scope: `403` with `error="insufficient_scope"`.
3. Clerk: create the scopes (OAuth applications → Scopes; Dashboard only); turn on JWT access tokens, PKCE and the audience claim; register the endpoint as an MCP resource; set `default_scopes` to `openid profile email <app>:read <app>:write` (applied only when a client omits `scope`).
4. CIMD: turn on **Publish CIMD support** (OAuth applications → Settings → Client onboarding), then check the issuer metadata has `client_id_metadata_document_supported: true` and `none` in `token_endpoint_auth_methods_supported`. Turn on DCR only for a client that needs it.
5. Set Clerk's production CNAMEs (`clerk`, `accounts`, mail, DKIM) to DNS only.
6. Verify the JWT against the issuer's JWKS; the verified result carries `clientId` as a required string. Give the audience and issuer refusal tests a `client_id`, so each fails on the check it names.
7. Convex: a `customJwt` provider per endpoint URL (`issuer`, `jwks`, `algorithm: "RS256"`, `applicationID` = endpoint URL). `identity.subject` is the Clerk user ID. Read the URLs from one env var; Convex fails a push when a variable `auth.config.ts` reads is unset, so deployments without MCP set a placeholder such as `none`.
8. The auth helper, for an identity carrying `client_id`: requires a read or write scope; rejects mutations and actions without the write scope; rejects OAuth entirely for account-wide resets and deletion and for administration (membership, roles, invites, integrations, sample data). Public actions call it before any work. A guard test fails when another file reads `ctx.auth` or a public action skips the helper.

Shared-instance scopes and failed sign-ins: [Clerk CIMD](clerk-cimd.md).
