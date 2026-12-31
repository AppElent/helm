---
type: runbook
description: Read when connecting Helm agents, handling callbacks or checking MCP behavior.
version: 2.0.0
---

# Helm MCP server

What Helm's MCP endpoint offers, who may use what, and how to connect and check
it. The rules every AppElent MCP server follows are in
[docs/standards/mcp.md](../standards/mcp.md); the views' design is
[designs/helm_final.md](../../designs/helm_final.md) "MCP views" (boards M1–M6).

- Endpoint: `https://<helm host>/mcp` (Streamable HTTP, stateless). Code:
  `src/lib/mcp/`.
- Sign-in: Clerk OAuth. A token needs `helm:read`, `helm:write` or both.
  Convex decides what each call may do (`convex/lib/auth.ts`); the MCP layer
  only hides what a token's scopes cannot use.
- Clerk email sign-in: a code, **never an email link**. A link opened in
  another browser or app than the one that asked for it fails with
  "Clientfout" / "De client komt niet overeen met wat verwacht werd"
  (`client_mismatch`), both on Helm's `/sign-in` and on the hosted
  sign-in before MCP consent (APP-1071). Keep `auth_email.sign_in_strategies`
  at `["email_code"]` on every Clerk instance Helm uses: the development
  instance `calm-cricket-82` has it since 2026-12-01 (it is shared, so this
  holds for every AppElent app on it); check the production instance before
  Helm goes there.

## Tools

| Tool | Scope | Model sees it | What it does |
| --- | --- | --- | --- |
| `get_current_user` | read | yes | Name, email, locale, time zone, granted scopes |
| `get_profile` | read | yes | Locale, name and time zone only |
| `list_open_items` | read | yes | Open items, oldest wait first, per section |
| `get_item` | read | yes | One item with its answer, delivery states and notes without an answer (APP-1833) |
| `list_answers` | read | yes | Answers, and in `notes` the notes sent without an answer (APP-1833); with write, marks both fetched |
| `show_item` | read | yes | The decision card view (M1–M3) |
| `show_inbox` | read | yes | The inbox view (M4, M5) |
| `show_connections` | read | yes | Connection status view (M6), with each connection's id for `callback.connectionId` |
| `list_routes` | read | yes | Each route's id, name, match, actions (with connection id and name), order and enabled; no URLs or secrets (APP-1176) |
| `post_item`, `update_item`, `resolve_item` | write | yes | Post and manage the agent's own items, plus scoped cleanup below |
| `propose_setup` | write | yes | Propose callbacks and routes as one `setup` item the user approves in the Helm app; refuses anything else with `setupNotAllowed` (APP-1176) |
| `post_prompt` | write | yes | For the Helm plugin for Claude Code only: post a `plan` or `permission` prompt whose title, question and options Helm writes in the owner's language. `post_item` and `update_item` refuse both kinds with `promptNotAllowed`; only the Helm app answers them, never a rule (APP-1170) |
| `ack_answer` | write | yes | Report back on an answer, plus scoped cleanup below |
| `ack_note` | write | yes | Report back on a note without an answer, once, with an optional reply the user reads under it; only the posting app or the cleanup operator, never the user's session (APP-1833) |
| `attach_thread` | write | yes | The "Prepare in T3" task writes back the idle thread and prompt of a manual item; needs the webhook's `requestId` (APP-1099) |
| `ask_item` | write | yes | Ask an item's question as a form (elicitation) |
| `answer_for_user` | write | yes | Answer another agent's question under the user's delegation rule |
| `answer_item` | write | no (`visibility: ["app"]`) | The card's answer button |

An agent can answer only through `answer_for_user`. Read `get_item` first
and copy its exact `item.updatedAt` timestamp into `itemVersion`. Send the
item ID, zero-based choice index, reason and, for a merge, the reviewed head
SHA. On `itemChanged`, discard the choice and review the new question. Helm checks the oldest matching enabled rule for
the caller's OAuth client. High and untiered merges require explicit
permission. A refusal ends the attempt. Only the user in Helm manages
rules. An agent cannot answer its own question, setup or rule review.

`get_item` and `list_answers` identify delegated answers by `via: "delegate"`.
The agent name survives a rename, the rule disappears from the response
after deletion, and `comment` holds the reason. The asking connection still
receives the callback and owns the acknowledgement.

`answer_item` and `ask_item` store the user's own pick through `items.answer`.
They refuse stale cards and cannot answer merge, release, design, datamodel,
setup or rule review items (`openInHelm`).

A setup item (APP-1176) is posted only through `propose_setup`. Approving it
runs `setupProposals.approve` in the Helm app: Helm makes the signing secrets,
then applies every callback and route in one mutation, or nothing when a
route or connection changed since the proposal (`setupStale`). The secret is
shown once to the user and never reaches the agent; `get_item` returns
`setup.state` and the new ids.

## Tasks

A client that declares the MCP Tasks extension (`io.modelcontextprotocol/tasks`,
protocol revision 2026-07-28) gets a task from `post_item` when the item has
`blocksWork: true`, at least one option and no callback. It polls `tasks/get`
and receives the answer without a callback or `list_answers` (APP-1171). Code:
`src/lib/mcp/tasks.ts`.

- **No task table.** The task id is the item id, and the task is read from the
  item and its current answer: `open` is `working`, `answered` is `completed`,
  `resolved` and `withdrawn` are `cancelled`. Access is the item's own: another
  user's task reads as "Task not found".
- **Lifetime.** `ttlMs` is `null`, because items are kept. Clients are asked to
  poll every 30 seconds.
- **Cancel.** `tasks/cancel` withdraws the open item, so the question leaves the
  inbox. It needs `helm:write` and the client that posted the item. An answer
  that came first stays.
- **Reopened item.** Its task reads `working` again, but a client stops polling at
  `completed`. When the user reopens
  the item and answers again, the new answer arrives through `list_answers`.
- **No `execution.taskSupport`.** The 2026-07-28 revision has no such tool field;
  the server decides per request.

Every other client, and every post with a callback, gets the item as before.

Claude Code does not declare the extension (checked on 2.1.353, interactive and
`-p`, APP-1820), and it fails the call if it gets a task anyway. So it gets the
item, and nothing wakes it: Claude Code agents post with a `callback`, as the
`wait-for-an-answer` skill says. Recheck when a Claude Code release declares the
extension.

## Cleaning up after another agent

Each user chooses their own cleanup operators (APP-2173): in Instellingen ›
Verbindingen, on web and iPhone, every active callback has a **Mag opruimen**
switch per connected agent that posted lately. A switch that is on lets that
OAuth client, in all its sessions, clean up after the owner's other agents on
that callback (`connections.cleanupAgents`, set by `connections.setCleanupAgent`
from the Helm app only, never over MCP). It never reaches another user's items:
the item, the callback and the grant must all belong to the caller. Turn the
switch off to revoke it; a revoked callback grants nothing.

The deployment-wide `HELM_CLEANUP_OPERATOR` variable that came before these
switches is retired (APP-2232), and nothing reads it at runtime anymore. The
`copyCleanupGrants` migration gave every callback without a list its own: an
active one got the pairs the variable named for it, a revoked one or one
without pairs an empty list, and a list already set stayed as it was. New
callbacks start with an empty list, and turning off the last switch leaves an
empty list. A callback without a list grants nothing.

To roll back, revert the change; never clear or unset a callback's list. A
reverted fallback reads the variable only for a callback without a list, so an
explicit list, even an empty one, keeps a switch turned off off. A grant
someone needs again is a switch in Verbindingen, never a new pair.

With `helm:write`, an allowed client can mark an open MCP request on that
active callback `obsolete` with a reason and the exact `updatedAt` from
`get_item` in `expectedUpdatedAt`. Setup requests are excluded. The original
request remains in history with the reason and the audit log records the
acting client. No answer or delivery is created.

It can also call `ack_answer` on another agent's answered request on that
callback, so an answer does not stay unacknowledged when the agent that posted
it no longer runs the operator. Only `done` is accepted, and `result` must hold
the evidence that the effect happened. A superseded or already acknowledged
answer is refused, nothing is carried out again, and the audit log records the
acting client. Editing, withdrawal and reporting `failed` remain restricted to
the posting client.

## Views

`show_item`, `show_inbox` and `show_connections` return a view
(`ui://helm/item|inbox|connections`) plus the same content as text for hosts
without views.

- The UI is `src/lib/mcp/views/ui/`, bundled into one HTML document at build
  time by `src/lib/mcp/views/vitePlugin.ts`. It loads nothing from elsewhere,
  so it needs no CSP allowances.
- The views speak the user's Helm language (`profiles.locale`), not the
  host's, and use the host's style variables with Helm's tokens as fallback.
- A pick on the card waits 5 seconds with "Undo", then calls `answer_item`
  and sends `updateModelContext` ("Eric answered APP-12: Merge.").
- The inbox opens a card by calling `show_item` itself; the model is not
  involved.
- "Open in Helm" opens `<helm host>/i/<itemId>` through the host's
  `openLink`.
- Claude serves the views from `<sha256(endpoint URL)[0:32]>.claudemcpcontent.com`;
  the resource sets that `domain`.

## Elicitation

`ask_item` asks the item's question as a form where the client declares
`elicitation.form` (MCP 2026-07-28, `input_required`). On accept it answers
once; on decline or cancel it answers nothing. It does not ask a client
without form elicitation, nor about a closed or app-only item, and says why
(`asked: false`, `reason`).

## Skills

Served through the skills extension (`skills/list`, `skill://…`). A skill
about writes is listed and readable only with `helm:write`.

| Skill | Scope |
| --- | --- |
| `whats-open` | read |
| `process-answers` | read |
| `post-a-decision` | write |
| `answer-on-behalf` | write |
| `wait-for-an-answer` | write |
| `set-up-a-callback` | write |
| `set-up-helm` | write |
| `triage-feedback` | write |

Files: `src/lib/mcp/skills/<name>/SKILL.md`. Bump `metadata.version` when a
skill changes. A test checks every backticked tool name a skill uses exists.

## Prompts and completions

| Prompt | NL title | EN title | Arguments |
| --- | --- | --- | --- |
| `whats-open` | Wat staat er voor me open | What is open for me | none |
| `summarize-item` | Vat dit item samen | Summarise this item | `itemId` (completes) |
| `propose-decision` | Stel een besluit voor | Propose a decision | `app` (optional, completes) |

Titles and text follow `profiles.locale`. Completions come from the user's
open items: item ids by id or title, apps by name, and section keys.

## Resources

| URI | What |
| --- | --- |
| `helm://inbox` | Every open item, as JSON |
| `helm://item/{id}` | One item with its answer and deliveries; lists open items |
| `helm://section/{key}` | The open items in one section; lists the nine sections |

Someone else's item reads as not found. Resources are **not subscribable**:
the endpoint is a stateless Worker with no stream to push
`notifications/resources/updated` on. Agents that wait use a task
([Tasks](#tasks)) or an item callback (`set-up-a-callback`).

## Connect a client

- Claude Code: `claude mcp add --transport http helm https://<helm host>/mcp`,
  then `/mcp` to sign in. Ask "Wat staat er voor me open?" or call
  `show_inbox`.
- Claude.ai: Settings → Connectors → Add custom connector with the same URL.
  It signs in through its own client, so test it separately.
- MCP Inspector against a local dev server: `pnpm dev`, then connect to
  `http://127.0.0.1:3047/mcp`.

## Check it

1. `pnpm vitest run --project web src/lib/mcp` covers every tool per scope and
   locale, the views, elicitation, resources, prompts and completions.
2. On a dev deployment: list tools with a read-only and a read-write token,
   open `show_item` in Claude (a card renders, the pick sends after 5 s, and
   the item shows answered in Helm), and `show_inbox` → tap an item → card.
3. `ask_item` in a client with form elicitation (Claude Code) shows the
   question as a form and the answer appears in Helm with "via elicitation".

## Known limits

- `answer_item` is hidden from the model by the host. A 2026-07-28 client
  that declares capabilities without the MCP Apps extension does not get it
  listed at all. The visibility flag is still advice to hosts, so a write
  token could call it directly; Convex then applies the same rules as for the
  app, and refuses app-only kinds. Helm cannot prove a person made the pick:
  `via` says which surface claims it.
- No resource subscriptions (see Resources).
- Views follow the user's Helm language even when the host's differs.
- Per account (APP-1946, APP-1961): at most 200 open posted items and 120 new
  posts in any rolling hour, across `post_item`, `post_prompt` and `propose_setup`
  (`USER_LIMITS` in `packages/core/src/model.ts`). Past them a post fails with
  `openItemsLimit` or `postRateLimit` and nothing is stored; resolve stale
  items or wait. A retry with an earlier `dedupeKey` still returns its item.

## Default waits and withdrawal callbacks (APP-2229)

The selected rule and the post each set a minimum wait. Count the longer
one from the latest content version or effective rule change. An optional
`delegationRules.waitFrom` preserves the prior start on a rename or repeated
toggle. Existing rules use `updatedAt`. Jobs check the deadline again when
they run, including jobs created before rollout.

Decide later adds withdrawal deliveries in the withdrawal transaction
(`scheduleWithdrawal` in `convex/lib/deliveries.ts`): one for the item
callback, and, since APP-2252, one per callback connection a route notified
for the withdrawn answer. Route receivers come from that answer's own
deliveries, never from the current routes, so a route change adds no
receivers. Like the item callback, a route receiver gets one whether or not
the original arrived (a manual retry or an expired claim leaves no proof it
never left), but only while its connection is the owner's and not revoked. A connection the item callback already reaches gets
one event. Issue actions are not replayed, and the draft note is never sent.
The optional `deliveries.event` is `reversed` for these. Missing means the
original answer path.

Each receiver hears about an item in order: the item's own URL, or one
callback connection, whether the item callback or a route reaches it. A
pending `callback.notify` waits for every older pending one to the same
receiver of another answer or event, so a withdrawal waits for an original
still out, and a later answer waits through the withdrawal's retries. The
index on item, callback flag and state finds them. A terminal failure
releases the next event. Two deliveries of the same answer and event (an
item callback and a route to one connection) do not wait for each other.

Receivers should accept `helm.item.reversed` with `itemId`, the withdrawn
`answerId` and ISO `reversedAt`. Verify signatures as for `helm.item.answered`.
Deduplicate on type and answer ID and read current state before acting.
A timeout can still reach the receiver. A reversal cannot undo work already
performed. Answer payloads and the `list_answers` cursor are unchanged.

To roll back, stop enqueueing reversals first and let pending events drain
with the event-aware worker. Rolling back APP-2252 alone: a worker from before
it fails pending route withdrawals as invalid, which only drops them. Keep the widened schema and index when reverting
the logic. An older worker would drop withdrawals as superseded. Restoring
creation-based deadlines could answer edited items early, so retain the
deadline check until their review windows expire. No backfill is required.
