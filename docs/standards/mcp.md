---
type: standard
kind: capability
description: Read when adding or changing an MCP server, its tools, skills, elicitation, tasks, transport, or client authentication.
version: 4.6.0
applies_to: [web, backend]
---

# MCP server

MCP tools are thin, authenticated adapters over the app's own domain services.

## Rules

- Domain services and permission checks stay in the app; the MCP layer is a thin transport adapter.
- Each tool has an input schema, a stable output, and declared permissions. Prefer narrow tasks over arbitrary execution primitives.
- Every call validates input and resolves identity before touching user data; deny when identity or scope cannot be resolved. Repeat resource-level permission checks inside domain operations. A tool name is never authorization.
- Define how non-browser clients obtain and present credentials, including expiry and scope; a browser session cookie is not available to them. Use OAuth for third-party account access, or explicitly configured internal access control.
- Remote endpoints never share request-specific mutable state across users: choose request-scoped stateless handling or explicit durable session state.
- Browser-reachable HTTP endpoints validate `Origin` against an explicit policy and protect tool discovery when metadata is sensitive.
- Tool responses never carry provider errors or secrets.
- stdio servers write protocol data only to stdout and diagnostics to stderr.
- **Required:** a tool that creates data takes a client-supplied idempotency key that the backend enforces: a retry with the same key and input returns the first result, and the same key with other input fails.
- **Default:** remote endpoints run the MCP SDK's stateless Streamable HTTP transport (no session ID, JSON responses, POST only; GET and DELETE answer `405`) in the app's own route. Use the Cloudflare Agents SDK only when the server needs durable sessions. Local servers use the MCP SDK over stdio.
- **Default:** a server that serves skills, elicitation, or tasks runs MCP TypeScript SDK 2.x (`@modelcontextprotocol/server`), which speaks protocol revision `2026-07-28`. Serve it through `createMcpHandler` with one server factory, so 2026 clients and the stateless 2025 fallback get the same tools.
- **Default:** keep the server's `instructions` short: what the app is, the account or shared-data rules, and "IDs come from list tools". Multi-step workflows and domain rules go in [skills](#skills).
- **Default:** remote user access uses the app's Clerk instance as the OAuth authorization server. See [OAuth with Clerk](#oauth-with-clerk).
- **Default:** two custom scopes, `<app>:read` and `<app>:write`. Register only the tools the token's scopes allow, so `tools/list` matches what the user granted.
- **Default:** annotate every tool. Reads set `readOnlyHint`; writes set `destructiveHint: false` and `idempotentHint` truthfully. Offer no delete tools; users delete in the app.
- **Default:** before a write whose values the agent inferred rather than the user spelled out, ask through [elicitation](#elicitation) when the client supports it; otherwise the instructions tell the agent to confirm in chat first.
- **Default:** include `get_current_user` (user ID, name, email, granted scopes, server time) so agents can confirm the account and resolve "today".
- **Default:** return results as `structuredContent` plus the same JSON as text. Errors show validation messages and the backend's user-facing messages only.
- **Required (shared data):** when data belongs to a group, household, or workspace, every tool takes that scope's ID explicitly, from a `list_<scope>s` tool. Check membership in the tool layer and again in the backend. Answer "not found" alike for a missing record, one in another scope, and a scope the caller is not in.
- **Default:** creates go through one backend helper that stores a per-user receipt (key, table, record ID): it requires the key for OAuth identities, replays the first result, rejects the key for another table, and re-creates the record when the earlier one was deleted. Delete receipts with the account and exclude them from exports.

## OAuth with Clerk

1. Serve RFC 9728 protected-resource metadata at
   `/.well-known/oauth-protected-resource/mcp` with `resource` = the endpoint URL,
   `authorization_servers` = the Clerk issuer (the Frontend API), and both scopes in
   `scopes_supported`. Relay Clerk's `/.well-known/oauth-authorization-server`
   from the app origin for clients that look there.
2. Answer requests without a valid token with `401` and
   `WWW-Authenticate: Bearer resource_metadata="<metadata URL>", scope="<scopes>"`.
   Answer a token without either scope with `403` and `error="insufficient_scope"`.
3. In Clerk: create the scopes (OAuth applications → Scopes; Dashboard only), and
   turn on JWT access tokens, PKCE, and the audience claim. Register the endpoint
   as an MCP resource. Set `default_scopes` to
   `openid profile email <app>:read <app>:write`; Clerk applies them only when a
   client omits `scope`.
   **Default:** leave dynamic client registration off. Claude.ai, Claude Code, and
   other current clients identify themselves with Client ID Metadata Documents
   (CIMD) when the authorization server metadata has both
   `client_id_metadata_document_supported: true` and `none` in
   `token_endpoint_auth_methods_supported`; turn on DCR only for a client that
   needs it. Turn on **Publish CIMD support** (OAuth applications → Settings →
   Client onboarding), then check both fields in the issuer's
   `/.well-known/oauth-authorization-server`. Clerk turns CIMD on by itself only
   for the first MCP server on an instance, so check it for every later one.
   **Required:** Clerk's production CNAMEs (`clerk`, `accounts`, mail, DKIM) are
   DNS only. A Cloudflare-proxied `accounts` record fails sign-in and consent with
   Cloudflare Error 1000.
4. Verify the JWT locally against the issuer's JWKS: issuer, `RS256`, and `aud`
   exactly equal to the endpoint URL. The audience check rejects tokens for other
   apps on a shared Clerk instance. Also require `sub` and a string `client_id`,
   so a session token cannot pass as a connected app; the verified result carries
   `clientId` as a required string. Answer every refused token with the same `401`
   challenge. Unit-test the verifier with each
   [refusal case](#verify), and give the audience and issuer cases a `client_id`
   so each fails on the check it names.
5. Convex: pass the same token to Convex and trust it with a `customJwt` provider
   per endpoint URL (`issuer`, `jwks`, `algorithm: "RS256"`, `applicationID` = the
   endpoint URL). `identity.subject` is the Clerk user ID, so existing ownership
   checks apply. Read the URLs from one env var. Convex fails a push when a
   variable `auth.config.ts` reads is unset, so every deployment defines it and
   deployments without MCP use a non-URL placeholder such as `none`.
6. A client holding the token can call Convex directly, so Convex enforces the
   scopes too. Route every `ctx.auth.getUserIdentity()` through one helper. For an
   OAuth identity (it carries `client_id`), it requires a read or write scope,
   rejects mutations and actions without the write scope, and lets account-wide
   resets and deletions reject OAuth identities entirely.
   **Required:** public actions call that helper too, before any work, and
   administration (membership, roles, invites, integrations, sample data, account
   deletion) rejects OAuth identities entirely. Add a guard test that fails when a
   file other than the helper reads `ctx.auth`, or when a public action skips it.

Clerk saves a CIMD client with the scopes it may request the first time that
client connects. A client first seen before the scopes or `default_scopes`
existed keeps failing with `invalid_scope` until its scopes are edited, or it is
deleted under OAuth applications so Clerk creates it again. The same snapshot
explains a `403 insufficient_scope` on a client that connected: `default_scopes`
do not apply, because the `401` challenge always sends `scope`.

On a Clerk instance shared by several apps, Claude.ai uses one CIMD client for
all of them. The [scope registry](mcp/clerk-scopes.json) lists every scope on
AppElent's shared production instance; every CIMD client there gets all of them.

- **New app:** add its scopes to the registry in the same PR that creates them
  in Clerk, then add them to every existing CIMD client, or the first connect
  fails with "Authorization with <name> failed" (`invalid_scope`).
- **New client:** a CIMD client is saved with the scopes it asked for on its
  first connect, so connecting Foundry first leaves it without Gather's scopes.
  Right after a new client's first connect, give it every scope in the
  registry. The agent that runs or prepares that first connect asks the user
  for it (in AppElent: one Helm `hands` item with the client's name and the
  exact scopes to add) and connects the next app only after it is done.

Nothing schedules the check for missing scopes. Run it after adding an app's
scopes and after a new client's first connect:

1. In a signed-in Clerk Dashboard, production instance, open OAuth applications.
   Save the page text of the Applications tab (all client types) and of the
   Scopes tab to two files.
2. In developer-home, run
   `pnpm clerk-cimd --clients <file> --scopes <file> --json`. It is read-only,
   compares both files with the registry and names each client that misses scopes.
3. Before posting a returned Helm item, list the open ones with
   `app: "Developer Home"`, `section: "hands"` and `limit: 100`. If a client
   already has one (`dedupeKey` starts with `clerk-cimd:<client_id>:`), update
   that item instead of posting a second.

Store MCP idempotency keys with an `mcp:` prefix so they cannot collide with the
app's own operation IDs.

## Implementation

1. Write the domain functions first and test them without MCP.
2. Remote: mount a dedicated `/mcp` route in the app. Build a new server and
   transport per request after authorization. Keep normal routing, bindings, and
   error handling.
3. Exclude `/mcp` and `/.well-known/` from service-worker navigation fallbacks.
4. Local: document the exact launch command and required environment variable names.
5. Document the endpoint, how each client connects, the Clerk and backend setup per
   environment, the tool list with required scopes, and limitations.

## Skills

**Default:** a server ships [Agent Skills](https://agentskills.io/specification)
through the Skills extension (`io.modelcontextprotocol/skills`, beta) for its
multi-step workflows and domain rules. Clients list them with `skills/list`, read
the files with `resources/read` under `skill://<name>/…`, and load one only when a
request matches, so they cost no context until then.

- Keep each skill in `src/lib/mcp/skills/<name>/SKILL.md` (plus any reference
  files) beside the server. `name` is kebab-case and equals the folder name;
  `description` says when to use it. Name tools by their exact names.
- Skills ship and version with the server: change one in the same PR as the tools
  it describes, and bump its `metadata.version`. Changed files change the
  published digests, so clients ask the user to approve the new version.
- Bundle the files at build time (for example Vite `import.meta.glob` with
  `?raw`) into `memorySkillFiles`, then `SkillsExtension.load` from
  `@modelcontextprotocol/server/ext/skills`. Workers have no file system.
- A skill never grants access: tools, scopes, and the backend still decide.
  Build one catalog per scope set at startup and attach the one the token's
  scopes match, so a skill about writes is listed, gettable, and readable only
  with the write scope, as `tools/list` is.
- Skills hold no user data, secrets, or per-user content. Stay within Claude
  Code's limits: 100 skills per server, 100 KB per text file, 400 KB per skill.

## Elicitation

On revision `2026-07-28`, a stateless server elicits through multi-round-trip
requests: the tool returns `inputRequired({ inputRequests: { confirm:
inputRequired.elicit({ message, requestedSchema }) } })`, and the client retries
the same call with `inputResponses`. The 2025 stateless fallback has no stream for
server-to-client requests, so it cannot elicit.

- Elicit only when the request's client capabilities declare `elicitation.form`.
  Otherwise run the tool as before; the instructions' confirm-in-chat rule covers
  that client.
- Read answers with `acceptedContent(ctx.mcpReq.inputResponses, key)` and validate
  them like any input. Decline or cancel writes nothing and returns a plain
  "not saved" result.
- Keep the elicitation to a confirmation or a choice the agent cannot make (for
  example which group). Never ask for credentials; use OAuth.
- The retry carries the same idempotency key. Prefer state in the arguments; when
  a handler needs `requestState`, mint it with `createRequestStateCodec` and
  `bind` it to the user.

## Tasks

**Optional:** answer a `tools/call` with a task (extension
`io.modelcontextprotocol/tasks`) only for work that outlasts one request, such as
a long import or an AI step. Fast tools stay synchronous.

- The server decides per request whether to answer with a task. Answer with
  `resultType: "task"` only when the request declares the extension.
- Task state lives in the backend, never in Worker memory: each request builds a
  new server, and a client may poll `tasks/get` on a new connection.
- When an existing record already holds the owner, state, and result, read the
  task from it and use the record's ID as the task ID, so the two cannot disagree.
  Otherwise add a Convex table keyed by task ID and owner, and tier it as a schema
  change.
- When the records expire, keep finished results at least an hour and set `ttlMs`
  to the longest run plus that retention. When they are never deleted, set `ttlMs`
  to `null`.
- `tasks/get`, `tasks/update`, and `tasks/cancel` resolve identity and check the
  owner. A malformed, unknown, or other user's task ID answers `-32602` "Task not
  found". A cancelled task stops its backend work.
- Take the task ID as `v.string()` and normalize it in the function
  (`ctx.db.normalizeId`). Production Convex hides argument validation errors, so a
  `v.id()` argument turns a malformed ID into a generic server error.

## File uploads

**Optional, experimental:** a tool that needs a file (a photo, a PDF) takes it
through the [file-uploads extension](https://github.com/modelcontextprotocol/experimental-ext-file-uploads),
never as a base64 string in an ordinary argument. Pin the extension revision you
implement, check type and size on the server, and store the bytes through the
app's file-storage rules. The extension is not part of the MCP specification and
may break between revisions.

## Views (MCP Apps)

**Default:** offer interactive views (`@modelcontextprotocol/ext-apps`) for what
people want to look at: a week, a list, a single record. Foundry's
`src/lib/mcp/views/` is the reference.

- A view tool returns the same `structuredContent` as text for hosts without
  views. Compute permissions such as `canWrite` on the server.
- Bundle the UI into one HTML resource at build time (a Vite plugin). Use the
  host's style variables with the app's tokens as fallback, and the app's own
  translations.
- Writes from a view call the normal write tools through the host with the same
  token. Keep the idempotency key until a create succeeds, and send
  `updateModelContext` after each change.
- Open CSP `resourceDomains` only for origins a view needs, such as the backend's
  file storage, and pass only `http(s)` links to `openLink`.
- Keep keyboard focus while a call runs (`aria-disabled` instead of `disabled`),
  and compute "today" on the viewer's device.

## Connector icon

Claude.ai shows the favicon of the endpoint's registrable domain (the apex), not
the subdomain's, and ignores `serverInfo.icons`. Serve an icon on the apex
domain, as the `services/apex-favicon` Worker does for `appelent.nl`. Still send
`serverInfo.icons` and `websiteUrl` for other clients.

## Verify

- Domain: success, invalid input, unauthorized resource, stable result, and failure response.
- Token verifier: another audience, another issuer, an expired token, a token signed by another key, a token without a string `client_id`, and a valid token with its scopes. Each refusal gets the endpoint's `401` challenge.
- Protocol: initialize, tools/list per scope, tools/call, unknown tool, invalid arguments, missing or expired credentials, wrong audience, and insufficient scope.
- Idempotency: the same key twice returns one record; the same key with other input fails.
- Shared data: a scope the caller is not in reads as "not found" for every tool.
- Views: a component test for each view that writes, covering success, retry with the same key, and the read-only state.
- Skills: `skills/list` per scope (a read-only token lists no write skill; `skills/get` and `resources/read` of one answer `-32602`), each entry's digests match the served bytes, and `instructions` name no workflow a skill owns.
- Elicitation: a client declaring `elicitation.form` gets `input_required` and writes once after accept, nothing after decline; a client without it writes on the first call with no `input_required`.
- Tasks: a task survives a new connection, and a malformed, unknown, or other user's task ID answers `-32602` "Task not found".
- End to end: complete a CIMD sign-in with PKCE and consent against the deployed endpoint, then connect a real client (Claude Code: `claude mcp add --transport http <name> <url>`, then `/mcp`) and call a read and a write tool. Connect Claude.ai separately: it uses its own client, callback, and Anthropic's servers, so a working Claude Code connection does not prove it.

## Troubleshooting

Claude.ai reports "Authorization with <name> failed" for any OAuth failure. Find
where the flow stops:

1. Tail the server's logs while connecting. Claude.ai calls the endpoint from
   `160.79.104.0/21` (user agent `python-httpx`): a `401` and a metadata fetch
   with no later request carrying a token means the failure is at the
   authorization server.
2. Read the `error` and `error_description` on Claude.ai's callback
   (`https://claude.ai/api/mcp/auth_callback?...`), for example from browser
   history. Clerk names the cause there, such as `invalid_scope`.
3. Run the authorize URL with Claude's client ID
   (`https://claude.ai/oauth/mcp-oauth-client-metadata`) and look for a hosted
   page that fails before the callback, such as a Cloudflare error.

## Migration

From 4.4: a server that answers with tasks takes task IDs as text and sets no task
field on its tools. Remove recorded exceptions that this version now allows.

From 4.3: run `pnpm clerk-cimd` yourself after adding an app's scopes or
connecting a new client; no nightly round does it.

From 4.2: on a shared Clerk instance, give each new CIMD client every scope in
the registry right after its first connect. AppElent apps add new scopes to
`toolkit/standards/mcp/clerk-scopes.json` in developer-home.

From 4.1: move workflow guidance from `instructions` into skills listed per scope,
and add elicitation for inferred writes. Both need SDK 2.x; servers that stay on
1.x keep confirm-in-chat. Tasks and file uploads are optional. Servers without
MCP need no change.

From 4.0: add the action gate and guard test, explicit scope IDs for shared data,
and the Gather scopes, or the scopes of any other new app, to existing CIMD
clients on a shared Clerk instance.

From 3.x: turn off DCR in Clerk unless a client needs it; CIMD covers Claude
clients. Set Clerk's CNAMEs to DNS only. Edit or delete CIMD clients created
before the scopes existed.

From 2.x: the remote default moves from the Cloudflare Agents SDK to the MCP SDK's
stateless transport. Existing Agents SDK servers may stay. New create tools need
idempotency keys. Replace custom token hand-off flows with Clerk OAuth when a server
must work with hosted clients such as Claude.ai or ChatGPT.
