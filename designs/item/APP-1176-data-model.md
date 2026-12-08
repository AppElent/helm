# Setup proposal: data model (APP-1176)

Approved by Eric on 8 Dec 2026 ("Goedkeuren", in Helm), as proposed. Build to this file; a deviation goes back to Eric. Written for the setup proposal card ([setup-proposal_final.md](setup-proposal_final.md)). It extends Helm's data model v2.1 (APP-1045) and the APP-1099 additions in [convex/schema.ts](../../convex/schema.ts).

## Summary

- **One new item kind, `setup`.** It is added to `ITEM_KINDS`, lands in Keuzes (`DEFAULT_SECTION.setup = "choice"`), and is app-only (`APP_ONLY_KINDS`). A connected app cannot answer it. It does not need a recent sign-in (card choice 4A).
- **One new table, `setupProposals`:** at most one row per `setup` item. It holds the exact change, the snapshot that detects staleness, the state, and what approving created.
- **`items` keeps its shape.** The proposal goes in its own table, so lists in Nu and Keuzes do not load the diff, and `postHash` stays a hash of the posted fields.
- **Applying is one internal mutation.** An action first makes the secrets, then one mutation rechecks the snapshot and writes everything, or nothing. This settles the "createCallback is an action" question (see "Atomic apply").
- **Existing rows stay untouched.** The new table is empty and the new kind is only added to a union. No backfill, no migration.

## Tables

### `items` (no new fields)

| Field | Value for a setup item |
| --- | --- |
| `kind` | `"setup"` (new literal in `itemKindValidator`, built from `ITEM_KINDS`). |
| `section` | `"choice"`, unless the agent names another section. |
| `options` | Set by Helm, not the agent, in the owner's locale: `[{ label: "Goedkeuren" }, { label: "Afwijzen" }]` (EN `Approve`, `Reject`). `recommended: 0`. |
| `title`, `why`, `question`, `summary`, `app`, `refs`, `blocksWork`, `callback`, `tier` | From the agent, as for every item. |
| `dedupeKey`, `postHash` | From `propose_setup`'s `key`. `postHash` covers the posted fields **and** the normalized change, so the same key with another change fails with `dedupeKeyConflict`. |

### `setupProposals` (new)

| Field | Validator | Required | Meaning |
| --- | --- | --- | --- |
| `owner` | `v.string()` | yes | The Clerk user id, like every row. |
| `itemId` | `v.id("items")` | yes | The `setup` item. Unique: one row per item. |
| `change` | `setupChangeValidator` (below) | yes | Exactly what approving does. Never changes after the post. |
| `before` | `v.array(v.object({ routeId: v.id("routes"), name: v.string(), match: routeMatchValidator, actions: v.array(routeActionValidator), enabled: v.boolean() }))` | yes | Each changed or disabled route as it was at proposal time. The card shows "was: …" from it, also after the route changes again. |
| `snapshot` | `setupSnapshotValidator` (below) | yes | What must still be true to apply. |
| `state` | `v.union(v.literal("open"), v.literal("applied"), v.literal("rejected"))` | yes | `open` until answered. "Stale" is never stored: it is computed live from `snapshot` (card choice 3A). |
| `applied` | `v.optional(v.object({ connectionIds: v.array(v.id("connections")), routeIds: v.array(v.id("routes")), at: v.number() }))` | no | What approving created or changed. The agent reads this in the answer; it never contains a secret. |
| `clientId` | `v.string()` | yes | The connected app that proposed it, for the audit trail. |
| `createdAt` | `v.number()` | yes | |
| `updatedAt` | `v.number()` | yes | |

Indexes:

| Index | Fields | Serves |
| --- | --- | --- |
| `by_item` | `["itemId"]` | The card on item detail (web, iOS, MCP `get_item`); approve and reject; deleting the row with its item. |
| `by_owner` | `["owner"]` | Account export and deletion. |

#### `setupChangeValidator`

```ts
v.object({
  /** Callback connections to add. Max 5. */
  connections: v.array(v.object({
    /** Local key, so routes in the same proposal can point to it: "c1". */
    ref: v.string(),
    name: v.string(),          // LIMITS.name; must be free among the owner's callbacks
    url: v.string(),           // https only, checked with callbackUrlOf
  })),
  /** Route operations. Max 20. */
  routes: v.array(v.union(
    v.object({ op: v.literal("add"), name: v.string(), match: routeMatchValidator,
               actions: v.array(proposedActionValidator), enabled: v.optional(v.boolean()) }),
    v.object({ op: v.literal("change"), routeId: v.id("routes"),
               name: v.optional(v.string()), match: v.optional(routeMatchValidator),
               actions: v.optional(v.array(proposedActionValidator)) }),
    v.object({ op: v.literal("disable"), routeId: v.id("routes") }),
  )),
})

/** A route action whose connection is an existing one or one added above. */
proposedActionValidator = v.object({
  type: routeActionTypeValidator,
  connection: v.union(
    v.object({ id: v.id("connections") }),
    v.object({ ref: v.string() }),       // must name a `connections[].ref`; only for callback.notify
  ),
  template: v.optional(v.object({ nl: v.optional(v.string()), en: v.optional(v.string()) })),
  value: v.optional(v.string()),
})
```

A `change` replaces only the fields it names; `actions` is the full new list. "Turn on again" is a `change` that is not allowed in v1: a proposal can only turn a route off.

#### `setupSnapshotValidator`

```ts
v.object({
  /** Every route the change touches, with its updatedAt at proposal time. */
  routes: v.array(v.object({ routeId: v.id("routes"), updatedAt: v.number() })),
  /** Every existing connection a proposed action uses, with its status then. */
  connections: v.array(v.object({ connectionId: v.id("connections"), status: connectionStatusValidator })),
})
```

The snapshot holds only what the change depends on. A delivery that updates an unrelated connection's `lastUsedAt` does not make a proposal stale.

### `audit` (no schema change)

New `action` values: `setupProposed` (actor `agent:<clientId>`), `setupApplied` and `setupRejected` (actor `user`), and `setupRefused` (actor `user`, detail the stale reason) when an approve finds the proposal stale.

## Relations

```mermaid
erDiagram
  items ||--o| setupProposals : "proposes"
  setupProposals }o--o{ routes : "changes (snapshot, before)"
  setupProposals }o--o{ connections : "uses or adds"
  items ||--o{ answers : "answered by"
  items ||--o{ audit : "logged in"
```

## Flow and rules

### Propose (`propose_setup`, MCP, connected apps with `helm:write`)

1. Validate the change. Refused with `invalidInput` when it is empty, over a limit, names a route or connection that is not the owner's, or uses a `ref` that is not in `connections`.
2. Refused with `setupNotAllowed` (new error code) for anything outside callbacks and routes: an OAuth connection, a secret, a device, a setting, or deleting or renaming a connection. The validator has no field for those, and an action whose connection is not `callback`, `issues` or `errors` of the right kind for its type (`ROUTE_ACTION_CONNECTION_KIND`) fails the same `checkActions` rules as `routes.save`.
3. Dedupe on `key` like `post_item`: the same key and input return the same item; the same key with another input fails with `dedupeKeyConflict`.
4. In one mutation: insert the item (kind `setup`, Helm's own options), insert the `setupProposals` row with `change`, `before` and `snapshot` read now, and write `setupProposed`.
5. The tool returns the item id and a readable summary of the change. Never a secret: no secret exists yet.

`list_routes` (MCP, read-only) returns each route's id, name, match, actions (type, connection id and name, template, value), order and enabled. It is how the agent builds a valid `change`. No secrets, URLs or delivery error text.

### Live staleness (item detail query)

`setupProposals.forItem` (public query, owner only, also through MCP `get_item`) returns `change`, `before`, `state`, `applied`, the connection names it needs, and `stale`: `null`, or the first reason found:

| Reason | When |
| --- | --- |
| `routeChanged` | a route in `snapshot.routes` is gone or its `updatedAt` differs. The card names it and its new `updatedAt`. |
| `connectionChanged` | a connection in `snapshot.connections` is gone, revoked, or in error. |
| `nameTaken` | a proposed connection or route name is now in use. |

### Atomic apply (`setupProposals.approve`, public **action**, Helm app only)

Why an action: `createCallback` generates the signing secret with `crypto.getRandomValues` and encrypts it with AES-GCM in an action, because a Convex mutation must be deterministic and cannot make a real secret. So:

1. `requireAppCaller` (a connected app is refused with `connectedAppRefused`). Load the proposal through an internal query. If it is not `open`, return `{ applied: false, reason: "itemClosed" }`.
2. **Outside the transaction, nothing is written.** For each new connection: make a secret with `newSigningSecret()`, and encrypt it and the URL with `encryptSecret`. Keep the plain secrets only in the action's memory.
3. Call **one** internal mutation, `setupProposals.apply`, with the proposal id, the ciphertexts and the secret hints. It:
   - rechecks that the item is the caller's, kind `setup`, status `open`, and the proposal is `open`;
   - rechecks the snapshot and the names, exactly as the live query does, and reruns `checkActions` on every resulting route;
   - throws `setupStale` (new error code, with the reason) if anything fails. Convex rolls back the whole mutation, so **nothing** is written;
   - inserts the callback connections (through the same helper `connections.insert` uses), maps each `ref` to its new id, then inserts, patches or disables the routes. New routes get `order` after the existing ones;
   - writes the answer (`choice` "Goedkeuren", `choiceIndex` 0, the note, `via: "app"`), sets the item to `answered`, sets the proposal to `applied` with `applied`, writes `setupApplied`, and schedules the item's normal deliveries.
4. On success, the action returns `{ applied: true, secrets: [{ connectionId, name, host, secret }] }`. The app shows one "Webhook toegevoegd" sheet per secret (card choice 2A). The plain secret is never stored, never put in the answer, and never sent to the agent.
5. On `setupStale`, the action writes `setupRefused` through a small internal mutation and returns `{ applied: false, reason }`; the ciphertexts are dropped. The card shows "Niet toegepast" and moves to the stale state.

Edge cases:

- **Two taps or two devices.** The second `apply` finds the proposal `applied` and throws `itemClosed`; it creates nothing.
- **The response is lost after commit** (app closed, network). The change is applied, but the secret was never shown. The item shows "Toegepast", and the callback row in Verbindingen offers "Maak een nieuw geheim" (`rotateSecret`), as for any lost secret.
- **Undo window.** The 5 s undo runs on the client before the action is called, as for every answer, so undo never needs a rollback.

### Reject (`setupProposals.reject`, public mutation, Helm app only)

Writes the answer (`choice` "Afwijzen", `choiceIndex` 1, the note), sets the item to `answered` and the proposal to `rejected`, writes `setupRejected`, schedules the deliveries. Connections and routes are not touched. A stale proposal can still be rejected.

### What the agent receives

The answer arrives like any other (`list_answers`, callback, route). `get_item` on a setup item adds `setup: { state, applied: { connections: [{ id, name }], routes: [{ id, name }] } }`. It never contains a URL's secret or a signing secret.

## Existing data

- **Production rows stay untouched.** `setupProposals` is a new, empty table. `setup` is a new literal in the item kind union; no existing item has it. No backfill, no migration, one deploy.
- **Readers of `ITEM_KINDS`:** `DEFAULT_SECTION`, `APP_ONLY_KINDS`, the section icon map, the MCP views and the messages get a `setup` entry in the same PR. `RECENT_SIGN_IN_KINDS` does not.
- **Item deletion:** deleting an item (`convex/items.ts`) also deletes its `setupProposals` row.
- **Route or connection deletion:** the proposal keeps the ids in `change`, `before` and `snapshot`; the live check then reports `routeChanged` or `connectionChanged`, and approving is refused.
- **Account export (when built):** `setupProposals` by owner through `by_owner`: `change` (URLs included, they are the user's own data), `before`, `state`, `applied`, `createdAt`. Omit `snapshot` and `clientId`.
- **Account deletion (when built):** delete `setupProposals` by owner through `by_owner`, in bounded batches, before the items they point to.

## Open for the build

- `setupNotAllowed` and `setupStale` are new error codes in `packages/core/src/errors.ts`, with Dutch and English text in `packages/core/src/messages.ts`.
- The skill `set-up-helm` (next to `set-up-a-callback`) tells the agent to call `list_routes` and `show_connections` first, then `propose_setup`.
