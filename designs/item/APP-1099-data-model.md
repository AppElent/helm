# Prepare in T3: data model (APP-1099)

Approved by Eric on 4 Dec 2026 ("Goedkeuren", in T3), as proposed. Build to this file; a deviation goes back to Eric. Written for the "Samen afmaken in T3" card ([prepare-in-t3_final.md](prepare-in-t3_final.md)). It extends Helm's data model v2.1 (APP-1045) in [convex/schema.ts](../../convex/schema.ts).

## Summary

- **One new table, `threadStarts`:** at most one row per item. It holds the start request's state (`pending`, `ready`, `failed`), the random request id that the write-back must show, the thread and the filled-in prompt.
- **One new optional field, `connections.purpose`:** marks the one callback connection that receives start requests ("T3 start"). Without it the card shows state 7.
- **`items` keeps its shape.** The write-back also adds the thread to `items.refs` (kind `thread`, provider `t3`, a `t3-thread://` URL), so it shows in Links like any other thread.
- **`deliveries` stays as it is.** Its rows belong to an answer (`answerId` is required) and retry for six hours; a start request has no answer and fails after 60 seconds. Widening `deliveries` would make `answerId` optional for every reader of an answer's deliveries.

## Tables

### `threadStarts` (new)

| Field | Validator | Required | Meaning |
| --- | --- | --- | --- |
| `owner` | `v.string()` | yes | The Clerk user id, like every row. |
| `itemId` | `v.id("items")` | yes | The `hands` item the thread is for. Unique: one row per item. |
| `connectionId` | `v.id("connections")` | yes | The "T3 start" callback connection the latest request went to. |
| `state` | `v.union(v.literal("pending"), v.literal("ready"), v.literal("failed"))` | yes | `pending`: sent, waiting for the thread. `ready`: the thread and prompt arrived. `failed`: the webhook failed or nothing came back within 60 s. |
| `requestId` | `v.string()` | yes | 128 random bits, new per attempt. Sent only in the signed webhook body; the write-back must repeat it. Never exported, never shown. |
| `attempts` | `v.number()` | yes | How many requests were sent: 1 on the first tap, +1 per "Opnieuw". |
| `requestedAt` | `v.number()` | yes | When the latest request was made. The timeout is `requestedAt + 60 s`. |
| `lastError` | `v.optional(v.string())` | no | Short English reason for logs and Sentry ("The webhook answered HTTP 500.", "No thread within 60 seconds."). The UI shows its own fixed copy (`item.t3.failedBody`), never this text. |
| `thread` | `v.optional(v.object({ id: v.string(), url: v.string(), title: v.optional(v.string()) }))` | no | The idle T3 thread: its id, its `t3-thread://` link, its title. Set on write-back. |
| `prompt` | `v.optional(v.string())` | no | The filled-in prompt, as the T3 task wrote it (max 20 000 characters). Shown and copied as is, never translated. |
| `readyAt` | `v.optional(v.number())` | no | When the thread arrived. |
| `clientId` | `v.optional(v.string())` | no | The connected app (OAuth client id) that wrote the thread back, for the audit trail. |
| `createdAt` | `v.number()` | yes | |
| `updatedAt` | `v.number()` | yes | |

Indexes:

| Index | Fields | Serves |
| --- | --- | --- |
| `by_item` | `["itemId"]` | The card's state on item detail (web, iOS, MCP `get_item`); the idempotency check on a tap; the write-back lookup; deleting an item's row with the item. |
| `by_owner` | `["owner"]` | Account export and deletion. |

No index on `state`: the 60 s timeout is a scheduled internal mutation per request, not a scan.

### `connections` (changed)

| Field | Validator | Required | Meaning |
| --- | --- | --- | --- |
| `purpose` **(new)** | `v.optional(v.literal("threadStart"))` | no | Set on the one `callback` connection that receives start requests. At most one per owner (checked in the mutation that sets it). Unset: an ordinary callback, as today. |

No new index: an owner has a handful of connections, so `by_owner_kind` (`kind = "callback"`) plus a filter on `purpose` serves the lookup.

### `items` (unchanged shape)

On write-back, Helm appends `{ kind: "thread", provider: "t3", externalId: thread.id, url: thread.url }` to `refs`, unless a ref with that `externalId` is there already, and bumps `updatedAt`. No other item field changes. `postHash` stays as posted, so the original poster's `post_item` retry still matches.

### `audit` (no schema change)

Two new `action` values: `threadRequested` (actor `user`, on a tap or "Opnieuw") and `threadAttached` (actor `agent:<clientId>`, on write-back).

## Relations

```mermaid
erDiagram
  items ||--o| threadStarts : "prepared in"
  connections ||--o{ threadStarts : "sent to"
  items ||--o{ answers : "answered by"
  answers ||--o{ deliveries : "delivered by"
  connections ||--o{ deliveries : "sent to"
  items ||--o{ audit : "logged in"
```

## Flow and rules

1. **Tap (public mutation, app only; a connected app is refused):** the item must be the caller's, kind `hands`, status open, and the owner needs a `threadStart` connection that is not revoked.
   - No row: insert one, `state: "pending"`, `attempts: 1`.
   - `pending` or `ready`: return the row unchanged. A second tap creates nothing.
   - `failed` ("Opnieuw"): new `requestId`, `attempts + 1`, `state: "pending"`, clear `lastError`.
   - In each new request: schedule the send now and the timeout at +60 s.
2. **Send (internal action):** POST `{type: "helm.item.start_thread", itemId, requestId, requestedAt}`, signed with Standard Webhooks like `convex/deliveries.ts`. One attempt, no retries: an error or non-2xx sets `failed` with `lastError`.
3. **Timeout (internal mutation):** if the row is still `pending` with the same `requestId`, set `failed` and `lastError`.
4. **Write-back (public mutation, MCP tool `attach_thread`, connected apps with `helm:write`):** args `itemId`, `requestId`, `thread`, `prompt`. It refuses with `notFound` unless the item is the caller's, kind `hands`, open, and has a row whose `requestId` matches. It writes only `thread`, `prompt`, `readyAt`, `clientId`, `state: "ready"` on the row and the one ref on the item. It also accepts a matching write-back after a timeout (`failed`): the thread exists, so showing it beats orphaning it. A `ready` row refuses a second write-back.

This replaces the `requirePostedByCaller` rule only for this one path: any of the owner's connected apps that knows the current `requestId` may attach a thread, and nothing else. `update_item` keeps its rule.

The card maps the row as the design says: no row → 1, `pending` → 2, `ready` → 3, `failed` → 6; no `threadStart` connection → 7.

## Existing data

- **Production rows stay untouched.** `threadStarts` is a new, empty table. `connections.purpose` is optional and unset on every existing row. No backfill, no migration, one deploy.
- **Item deletion:** deleting an item (`convex/items.ts`, which already removes its deliveries) also deletes its `threadStarts` row.
- **Connection deletion or revoke:** the row keeps its `connectionId`. A tap or "Opnieuw" then finds no live `threadStart` connection and the card shows state 7; a `ready` row still shows its thread.
- **Account export (when built):** `threadStarts` is read by owner through `by_owner`. Export `state`, `attempts`, `requestedAt`, `thread`, `prompt`, `readyAt`, `lastError`; omit `requestId` and `clientId`. `connections.purpose` is exported with its connection.
- **Account deletion (when built):** `threadStarts` rows are deleted by owner through `by_owner`, in bounded batches, before the items they point to. Nothing else references them.
