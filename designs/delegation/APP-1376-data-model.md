# On your behalf: data model (APP-1376)

Approved by Eric on 11 Dec 2026, together with the design in [delegation_final.md](delegation_final.md) (round [delegation_round1.html](delegation_round1.html)). Written against helm `main` at `ec0927e`. It extends Helm's data model v2.1 (APP-1045), the APP-1099 additions and the APP-1176 setup proposals in [convex/schema.ts](../../convex/schema.ts). It follows the approved choices 1A–5A.

## Summary

- **One new table, `delegationRules`.** A rule names who may answer (one connected MCP app, or "the recommendation after a wait") and which items (sections, maximum tier, apps, askers). Only the user, in the Helm app, can create, change or delete one.
- **`answers` gets five optional fields:** who answered for the user and under which rule, and the reversal link in both directions. `via` gets two new literals, `delegate` and `default`.
- **`items` gets one optional field, `defaultAnswer`:** what the poster asked (`defaultAfter`), and what Helm made of it (when, under which rule, or why it ignores it).
- **One new item kind, `ruleReview`,** and one new origin, `{ type: "helm" }`, for the weekly suggestion. Its proposal lives in a new table, `ruleReviews`, the same way `setupProposals` holds a setup item's change.
- **Stats are counted, not stored.** Per rule: answers by `ruleId`, reversed ones by `reversedAt`. A new index keeps that a range read.
- **Existing rows stay untouched.** Every new field is optional, both tables start empty, and without a rule every check refuses exactly as today. No backfill, no migration, one deploy.

## Tables

### `delegationRules` (new)

| Field | Validator | Required | Meaning |
| --- | --- | --- | --- |
| `owner` | `v.string()` | yes | The Clerk user id. |
| `name` | `v.string()` | yes | The user's own name for the rule ("HoE: kleine merges en keuzes"). `LIMITS.name`. Unique per owner. |
| `answerer` | `answererValidator` (below) | yes | Who answers under this rule. |
| `match` | `delegationMatchValidator` (below) | yes | Which items. |
| `allowHighMerge` | `v.boolean()` | yes | A delegate may answer `merge` items on tier `high` (or without a tier) only when this is `true`. Default `false`. Ignored for `default` rules: a default answer never merges on tier high. |
| `enabled` | `v.boolean()` | yes | The switch on the rule. An off rule matches nothing but keeps its stats. |
| `createdAt` | `v.number()` | yes | "sinds 2 dec". |
| `updatedAt` | `v.number()` | yes | Also the staleness snapshot for a weekly suggestion. |
| `disabledAt` | `v.optional(v.number())` | no | "Uit sinds 6 dec". |

```ts
answererValidator = v.union(
  v.object({
    type: v.literal("agent"),
    /** The OAuth client id of the delegate's MCP connection (Caller.clientId). */
    clientId: v.string(),
    /** The name shown in Helm, from the agent's last post or chosen by the user. */
    name: v.string(),
  }),
  v.object({
    type: v.literal("default"),
    /** Minutes an item must wait unanswered. Min 30, max 10 080 (7 days). */
    afterMinutes: v.number(),
  }),
)

delegationMatchValidator = v.object({
  /** At least one. A `default` rule may not name `merge` or `release`. */
  sections: v.array(sectionValidator),
  /** The highest tier it covers. An item without a tier counts as "high". */
  maxTier: tierValidator,
  /** App tags (`items.appKey`); absent means every app. */
  apps: v.optional(v.array(v.string())),
  /** Asker client ids (`items.origin.clientId`); absent means every agent. Pulled and app items never match. */
  askers: v.optional(v.array(v.string())),
})
```

The issue's build criteria say "kind, tier, app and origin". The round matches on **section** instead of kind, because that is what the user sees and picks (Design & datamodel covers both `design` and `datamodel`). The item's kind still decides the special rules below (merge, release, setup).

Indexes:

| Index | Fields | Serves |
| --- | --- | --- |
| `by_owner` | `["owner"]` | The rules screen; the default-answer check; account export and deletion. |
| `by_owner_client` | `["owner", "answerer.clientId"]` | A delegate's answer: only that client's rules. |

### `answers` (new optional fields)

| Field | Validator | Meaning |
| --- | --- | --- |
| `via` | add `v.literal("delegate")`, `v.literal("default")` | How the answer came. Existing values stay. |
| `ruleId` | `v.optional(v.id("delegationRules"))` | The rule it was given under. Set for `delegate` and `default`. Kept after the rule is deleted ("regel verwijderd"). |
| `delegate` | `v.optional(v.object({ clientId: v.string(), name: v.string() }))` | Who answered, for `via: "delegate"`. The name is copied, so the mark reads the same after a rename. |
| `reversedAt` | `v.optional(v.number())` | Set when the user reversed this answer. It is also superseded (`supersededAt`). |
| `reverses` | `v.optional(v.id("answers"))` | On the user's own answer: the delegate or default answer it replaces. |

For a delegate answer, `comment` holds the delegate's reason ("Reden"), required and at most `LIMITS.comment`. For a default answer it stays empty.

New index: `by_owner_rule_at` on `["owner", "ruleId", "at"]` for the stats and the rule's "Laatste antwoorden". Another index, `by_owner_via_at` on `["owner", "via", "at"]`, serves the quiet row in Nu and the "Namens jou" filter: the `delegate` and `default` answers of the last 24 hours.

### `items` (one new optional field)

| Field | Validator | Meaning |
| --- | --- | --- |
| `defaultAnswer` | `v.optional(defaultAnswerValidator)` | Present only when the poster sent `defaultAfter`. |

```ts
defaultAnswerValidator = v.object({
  /** What the poster asked, in minutes. */
  afterMinutes: v.number(),
  /** When Helm will answer, or absent when it will not. */
  at: v.optional(v.number()),
  ruleId: v.optional(v.id("delegationRules")),
  /** Why Helm will not answer by default ("Gevraagd, niet toegestaan"). */
  ignored: v.optional(v.union(
    v.literal("noRule"), v.literal("noRecommendation"), v.literal("kindNotAllowed"),
  )),
  /** The scheduled job, so a new decision cancels the old one. */
  jobId: v.optional(v.id("_scheduled_functions")),
})
```

`post_item` and `update_item` get an optional `defaultAfter` (minutes, 30 to 10 080). `postHash` covers it **only when set**, so the hash of every post without it stays the same.

### `ruleReviews` (new)

One row per `ruleReview` item, like `setupProposals`.

| Field | Validator | Required | Meaning |
| --- | --- | --- | --- |
| `owner` | `v.string()` | yes | |
| `itemId` | `v.id("items")` | yes | The suggestion item. Unique. |
| `ruleId` | `v.id("delegationRules")` | yes | |
| `week` | `v.string()` | yes | ISO week, "2026-W49". One suggestion per rule per week. |
| `stats` | `v.object({ answered: v.number(), reversed: v.number(), quietWeeks: v.number() })` | yes | The numbers on the card, frozen at posting. |
| `proposal` | `v.union(v.object({ op: v.literal("widen"), match: delegationMatchValidator }), v.object({ op: v.literal("narrow"), match: delegationMatchValidator }))` | yes | The rule's new `match`. |
| `ruleUpdatedAt` | `v.number()` | yes | The rule's `updatedAt` at posting. A different value now means "verouderd". |
| `state` | `v.union(v.literal("open"), v.literal("applied"), v.literal("kept"), v.literal("disabled"))` | yes | |
| `createdAt`, `updatedAt` | `v.number()` | yes | |

Indexes: `by_item` (`["itemId"]`), `by_owner_rule_week` (`["owner", "ruleId", "week"]`, for the once-a-week check), `by_owner` (export and deletion).

### Model constants ([packages/core/src/model.ts](../../packages/core/src/model.ts))

- `ITEM_KINDS` gets `ruleReview`; `DEFAULT_SECTION.ruleReview = "choice"`; `ruleReview` goes in `APP_ONLY_KINDS`, not in `RECENT_SIGN_IN_KINDS`.
- `REVERSE_WINDOW_MS = 24 * 60 * 60 * 1000` (choice 3A).
- `DEFAULT_MIN_MINUTES = 30`, `DEFAULT_MAX_MINUTES = 10_080`.
- `originValidator` gets `v.object({ type: v.literal("helm") })`, posted only by Helm's own internal functions. `routeMatchValidator.origin` gets `"helm"` too, so a route can match it.

### `audit` (no schema change)

New `action` values: `ruleCreated`, `ruleChanged`, `ruleDisabled`, `ruleDeleted` (actor `user`); `answeredByDelegate` (actor `agent:<clientId>`, detail the rule id); `answeredByDefault` (actor `helm`); `delegateRefused` (actor `agent:<clientId>`, detail the reason); `answerReversed` (actor `user`); `ruleReviewPosted` (actor `helm`).

## Relations

```mermaid
erDiagram
  delegationRules ||--o{ answers : "given under"
  answers |o--o| answers : "reverses"
  items ||--o{ answers : "answered by"
  items }o--o| delegationRules : "defaultAnswer.ruleId"
  delegationRules ||--o{ ruleReviews : "reviewed weekly"
  items ||--o| ruleReviews : "suggests"
```

## Flow and rules

### Rules (public, Helm app only)

`delegation.list` (query), `delegation.save` (mutation, create or change), `delegation.setEnabled`, `delegation.remove`. Each resolves its caller with `requireAppCaller` from [convex/lib/auth.ts](../../convex/lib/auth.ts): a connected app is refused with `connectedAppRefused`, so no agent can ever write a rule.

`delegation.save` checks:

1. `name` free among the owner's rules; at least one section; `afterMinutes` within the bounds.
2. A `default` rule cannot name `merge` or `release` (`invalidInput`): the timer has no Face ID and no `headSha` it saw.
3. A rule whose sections include `merge` or `release`, or that turns `allowHighMerge` on, needs a recent sign-in (the same `RECENT_SIGN_IN_MS` check as a merge answer, or the device key on iOS). Without it: `recentSignInRequired`, and the client runs the confirmation, then saves.
4. An `agent` rule's `clientId` must be one the owner has seen post through MCP (the agents list in Verbindingen). The picker only offers those.

`delegation.list` returns each rule with its stats: `week` (answers and reversals since Monday 00:00 in the owner's time zone), `total`, and `weeks` (the last 4 ISO weeks), counted through `by_owner_rule_at`. A rule has at most a few hundred answers a month, so this stays a bounded range read; if a rule ever passes 1 000 answers in four weeks, the query caps the count and shows "1000+".

### A delegate answers (`answer_for_user`, MCP, visible to the model, `helm:write`)

Input: `itemId`, `choiceIndex`, `reason` (required), `headSha` (for a merge). One internal mutation:

1. The item is the owner's and `open`. Else `itemClosed` or `notFound`.
2. **Not its own question:** when `item.origin.type === "mcp"` and `item.origin.clientId === caller.clientId`, refuse with `delegateOwnItem`.
3. Load the caller's enabled rules through `by_owner_client`. The first rule (oldest first) that matches the item wins. No match: `delegateNotAllowed`, the same refusal an agent gets today.
4. **Matching:** section in `match.sections`; `tierRank(item.tier ?? "high") <= tierRank(match.maxTier)`; `appKey` in `match.apps` when set; `origin.type === "mcp"` and `origin.clientId` in `match.askers` when set. Kind `setup` and `ruleReview` never match (they change Helm itself).
5. **Merge:** for a `merge` item on tier `high` or without a tier, the rule must have `allowHighMerge`. The existing `headSha` check against the `pr` ref stays and runs first.
6. Write the answer with `via: "delegate"`, `ruleId`, `delegate`, `comment: reason`, `waiting: true`, `clientId` from the item (as today, so `list_answers mine` finds it for the asker). Set the item `answered`, cancel a pending default job, write `answeredByDelegate`, schedule the deliveries. The callback and routes run exactly as for the user's own answer.

`answer_item` (the view's hidden tool) keeps refusing app-only kinds for a connected app; it is the user's tool through a view, not the delegate path.

### Default answers

> [APP-2229 supersedes the original deadline and Decide later callback behavior](../../docs/runbooks/mcp.md#default-waits-and-withdrawal-callbacks-app-2229).
> The longer wait restarts after content or effective rule changes. Decide later
> sends `helm.item.reversed` to the item callback.

- **When it is decided:** on `post_item` and `update_item` with `defaultAfter`, on every rule save, enable or delete, and when an item is reopened. One helper, `decideDefault(ctx, item)`, picks the enabled `default` rule that matches (same matching as above) with the shortest `afterMinutes`, and sets `defaultAnswer.at = item.createdAt + max(afterMinutes(item), afterMinutes(rule)) * 60 000` (choice 5A). It cancels the old job and schedules `delegation.answerByDefault` at `at` with `ctx.scheduler.runAt`.
- **Ignored:** no matching rule → `ignored: "noRule"`; no `recommended` → `"noRecommendation"`; kind `merge`, `release`, `setup` or `ruleReview` → `"kindNotAllowed"`. The item shows the footnote of state D2.
- **The job** (`delegation.answerByDefault`, internal mutation): reloads the item; does nothing unless it is still `open`, its `defaultAnswer.jobId` is this job, the rule still exists, is enabled and still matches, and `recommended` is still set. Then it writes the answer with `via: "default"`, `ruleId`, `choiceIndex: recommended`, and goes on as step 6 above (`answeredByDefault`).
- **The race with the user:** Convex mutations are serializable. Whichever commits first wins; the other finds the item answered and stops. The user's answer cancels the job, but the job's own status check is what makes it safe.

### Reversing (`answers.reverse`, public mutation, Helm app only)

Args: `answerId`, and either `choiceIndex` with an optional `note`, or `later: true`.

1. `requireAppCaller`. The answer is the owner's, current (not superseded), `via` is `delegate` or `default`, and `Date.now() - answer.at <= REVERSE_WINDOW_MS`. Else `reverseClosed`.
2. Patch the old answer: `supersededAt`, `reversedAt`, `waiting: false`. Pending deliveries of it fail with "Cancelled: the answer was reversed." (the same loop as `reopen`).
3. `later: true`: the item goes back to `open` (as `reopen` does, and `decideDefault` runs again, which never re-arms a default from the rule that was just reversed for this item). Otherwise: write the user's answer (`via: "app"`, `reverses: answerId`, the note), keep the item `answered`, schedule its deliveries.
4. The callback payload of the new answer carries `reverses` (the old answer id) so the asker knows to act again. Over MCP, `list_answers` and `get_item` show the old answer as `reversed`.
5. Write `answerReversed`. The client runs the usual 5 s undo before it calls this, so undo never needs a rollback.
6. When the old answer has an `ack` with outcome `done`, the response says so (`agentActed: true`), and the sheet shows the "De agent heeft al gehandeld" warning before the user picks.

The existing `reopen` stays for failed deliveries. On a delegate or default answer it also sets `reversedAt`, so the stats count it as a reversal.

### Weekly suggestion (cron, Helm itself)

- `crons.weekly("ruleReviews", { dayOfWeek: "monday", hourUTC: 7, minuteUTC: 0 })` through `runCron`, target `delegation.postReviews`. 07:00 UTC is 08:00 in winter; summer time makes it 09:00, which the round accepts.
- Per owner, per enabled rule with at least one answer in the last ISO week and no `ruleReviews` row for that week: compute the stats and the proposal, then insert the item (origin `helm`, kind `ruleReview`, section `choice`, options in the owner's locale) and the `ruleReviews` row in one mutation. `dedupeKey` is `helm:ruleReview:<ruleId>:<week>`.
- **The proposal (choice 4A):**
  - Widen when there were 0 reversals for 4 weeks in a row and at least 5 answers last week: raise `maxTier` one step (low → med → high). At `high`, add the next section from the order Keuzes, Feedback, Testen, Mergen; never `allowHighMerge`, never `release`. Nothing left to add: the item offers Houden and Uitzetten only.
  - Narrow when reversals were at least 20 % of last week's answers (and at least 2): when the reversed answers share one app or one section that the rule has more than one of, drop the others; else lower `maxTier` one step; at `low`, propose Uitzetten as the recommendation.
  - Otherwise: no item that week ("Houden" needs no question).
- **Answering** (`ruleReviews.decide`, public mutation, Helm app only; `ruleReview` is in `APP_ONLY_KINDS`): the proposal applies the new `match` to the rule after checking `rule.updatedAt === ruleUpdatedAt` (else `ruleReviewStale`, state K3); Houden only answers; Uitzetten sets `enabled: false`. A widening that adds `merge` needs the recent sign-in like a rule save. Each writes the answer (`via: "app"`) and sets `state`.

### What the agents receive

- `list_answers` and `get_item` add `via`, `delegate`, `rule` (`{ id, name }`), `reversed` and `reverses` to each answer. An agent that ignores them sees the same answer shape as today.
- The MCP server text and [docs/runbooks/mcp.md](../../docs/runbooks/mcp.md) change from "never answer items" to "answer only with `answer_for_user`, only where the user's rule allows it, with a reason". A new skill, `answer-on-behalf`, tells a delegate to call `get_item` first and to accept `delegateNotAllowed` without retrying.

## Existing data

- **Production rows stay untouched.** `delegationRules` and `ruleReviews` start empty. `answers.via` and `items.origin` only gain union members; existing values stay valid. `answers.ruleId`, `delegate`, `reversedAt`, `reverses` and `items.defaultAnswer` are optional and absent on every existing row. No backfill, no migration.
- **Installed iOS builds:** neither app reads `answers.via` today (checked: no use in `apps/mobile/src` or `src/features`), and public query return validators only gain optional fields, so an older build shows a delegate answer as an ordinary answer, without the mark. That is acceptable for the OTA window.
- **Readers of `ITEM_KINDS`:** `DEFAULT_SECTION`, `APP_ONLY_KINDS`, the section icon map (`ruleReview`: Lucide `user-round-check`, SF Symbol `person.crop.circle.badge.checkmark`), the MCP views and the messages get an entry in the same PR.
- **Deleting a rule:** answers keep `ruleId` (shown as "regel verwijderd"); open items with `defaultAnswer.ruleId` get `decideDefault` again; its open `ruleReview` item is resolved with `outcome: "obsolete"`.
- **Deleting an item:** also deletes its `ruleReviews` row.
- **Account export (when built):** `delegationRules` and `ruleReviews` by owner through `by_owner`, minus `jobId`.
- **Account deletion (when built):** `ruleReviews`, then `delegationRules`, by owner, in bounded batches, before the items.

## Open for the build

- New error codes in [packages/core/src/errors.ts](../../packages/core/src/errors.ts), each with Dutch and English text: `delegateNotAllowed`, `delegateOwnItem`, `reverseClosed`, `recentSignInRequired` (if not already covered by the merge path), `ruleReviewStale`.
- Whether `answer_for_user` should also accept a `defaultAfter`-style "answer if nobody else did by then". The round says no: a delegate answers now or not at all.
- The build splits in three PRs, each blocked by the one before, as [delegation_final.md](delegation_final.md#build-order) says: (1) schema, rules screen and the delegate path; (2) reversal and default answers; (3) stats per rule and the weekly suggestion.
