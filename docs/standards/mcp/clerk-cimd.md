---
type: standard
kind: capability
version: 1.1.0
applies_to: [web, backend]
description: Keep CIMD client scopes complete on a shared Clerk instance, and trace a failed Claude.ai MCP sign-in.
---

# Clerk CIMD clients

Steps for the [MCP standard](../mcp.md).

## Hazards

- Clerk saves a CIMD client with the scopes it requested on its first connect. A client first seen before the scopes or `default_scopes` existed fails with `invalid_scope` until its scopes are edited, or it is deleted under OAuth applications so Clerk recreates it.
- The same snapshot explains `403 insufficient_scope` on a connected client: the `401` challenge always sends `scope`, so `default_scopes` never apply.
- Claude.ai uses one CIMD client for every app on a shared instance, so connecting Foundry first leaves it without Gather's scopes.
- Clerk enables CIMD by itself only for the first MCP server on an instance.
- Several products can share one metadata document, so Clerk's client name may not be the product's: Grok signs in with Cursor's (`https://cursor.com/oauth/mcp-client.json`). Find a product's client by its redirect URIs.

## Scopes

- **New app:** add its scopes to [the registry](clerk-scopes.json) in the PR that creates them in Clerk, then to every existing CIMD client, or the first connect fails with "Authorization with <name> failed".
- **New client:** right after its first connect, give it every registry scope. The agent that runs or prepares that connect asks the user (in AppElent: one Helm `hands` item naming the client and exact scopes) and connects the next app only after.

## Check missing scopes

Run after adding an app's scopes and after a new client's first connect:

1. In the Clerk Dashboard, production instance, OAuth applications: save the page text of the Applications tab (all client types) and the Scopes tab to two files.
2. In developer-home: `pnpm clerk-cimd --clients <file> --scopes <file> --json`. Read-only; names each client missing scopes.
3. Before posting a returned Helm item, list open items with `app: "Developer Home"`, `section: "hands"`, `limit: 100`. If the client has one (`dedupeKey` starts with `clerk-cimd:<client_id>:`), update it instead.

## Troubleshooting

Claude.ai says "Authorization with <name> failed" for any OAuth failure.

1. Tail server logs while connecting. Claude.ai calls from `160.79.104.0/21` (user agent `python-httpx`): a `401` and metadata fetch with no later token request means the authorization server failed.
2. Read `error` and `error_description` on the callback (`https://claude.ai/api/mcp/auth_callback?...`), e.g. from browser history.
3. Run the authorize URL with Claude's client ID (`https://claude.ai/oauth/mcp-oauth-client-metadata`) and look for a hosted page failing before the callback, such as a Cloudflare error.
