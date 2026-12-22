---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, backend]
description: Steps for MCP skills, elicitation, tasks, file uploads, views, and the connector icon.
---

# MCP extensions

Steps for the [MCP standard](../mcp.md).

## Skills

[Agent Skills](https://agentskills.io/specification) through `io.modelcontextprotocol/skills` (beta): clients list them with `skills/list`, read `skill://<name>/…` with `resources/read`, and load one only when a request matches.

- Keep each in `src/lib/mcp/skills/<name>/SKILL.md` beside the server. `name` is kebab-case and equals the folder; `description` says when to use it. Name tools exactly.
- Change a skill in the PR that changes its tools and bump `metadata.version`. Changed digests make clients ask the user to approve.
- Workers have no file system: bundle at build time (Vite `import.meta.glob` with `?raw`) into `memorySkillFiles`, then `SkillsExtension.load` from `@modelcontextprotocol/server/ext/skills`.
- Build one catalog per scope set at startup and attach the one the token matches, so a write skill is listed, gettable and readable only with the write scope.
- Claude Code limits: 100 skills per server, 100 KB per text file, 400 KB per skill.

## Elicitation

On `2026-07-28`, a stateless tool returns `inputRequired({ inputRequests: { confirm: inputRequired.elicit({ message, requestedSchema }) } })` and the client retries with `inputResponses`. The 2025 stateless fallback cannot elicit.

- Elicit only when the request's capabilities declare `elicitation.form`.
- Read answers with `acceptedContent(ctx.mcpReq.inputResponses, key)` and validate them. Decline or cancel writes nothing and returns "not saved".
- Ask only for a confirmation or a choice the agent cannot make, such as which group.
- The retry carries the same idempotency key. Prefer state in arguments; a needed `requestState` is minted with `createRequestStateCodec` and `bind`-ed to the user.

## Tasks

Extension `io.modelcontextprotocol/tasks`, only for work outlasting a request (long import, AI step).

- Answer `resultType: "task"` only when the request declares the extension.
- State never lives in Worker memory: each request builds a new server, and clients poll `tasks/get` on new connections.
- If an existing record holds owner, state and result, read the task from it and use the record's ID as the task ID, so the two cannot disagree. Otherwise add a Convex table keyed by task ID and owner, tiered as a schema change.
- Expiring records keep finished results at least an hour, with `ttlMs` = longest run plus retention; never-deleted records set `ttlMs: null`.
- `tasks/get`, `tasks/update` and `tasks/cancel` check the owner. Malformed, unknown or another user's ID answers `-32602` "Task not found". Cancel stops backend work.
- Take the task ID as `v.string()` and normalize it with `ctx.db.normalizeId`: production Convex hides validation errors, so `v.id()` turns a malformed ID into a generic server error.

## File uploads

Use the [file-uploads extension](https://github.com/modelcontextprotocol/experimental-ext-file-uploads); check type and size on the server and store bytes under the app's file-storage rules. It may break between revisions.

## Views

Foundry's `src/lib/mcp/views/` is the reference.

- Return the same `structuredContent` as text for hosts without views; compute permissions such as `canWrite` on the server.
- Bundle the UI into one HTML resource at build time. Use host style variables with app tokens as fallback, and the app's translations.
- Writes from a view call the normal write tools through the host with the same token. Keep the idempotency key until a create succeeds; send `updateModelContext` after each change.
- Open CSP `resourceDomains` only for needed origins; pass only `http(s)` links to `openLink`.
- Keep focus during calls (`aria-disabled`, not `disabled`); compute "today" on the viewer's device.

## Connector icon

Claude.ai ignores `serverInfo.icons` and shows the apex domain's favicon: serve one there, as `services/apex-favicon` does for `appelent.nl`. Still send `serverInfo.icons` and `websiteUrl`.
