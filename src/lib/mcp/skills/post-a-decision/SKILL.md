---
name: post-a-decision
description: Use when you need the user to decide, approve, test or hand something back, and they are not answering you in chat. Covers writing a good Helm item and posting it with post_item.
metadata:
  version: "8"
  access: write
---

# Post a decision

1. Call `get_profile` once. Write the item in its `locale` (`nl` or `en`).
2. Pick the `kind`:
   - `choice`: pick one of a few options.
   - `merge` or `release`: approve shipping.
   - `design` or `datamodel`: approve a design or data model.
   - `feedback`, `test`, `hands` (the user has to do something by hand),
     `triage`.
3. Call `post_item` with:
   - `dedupeKey`: stable for this question, such as `merge:AppElent/helm#12`.
     Retrying with the same key and content is safe; to change the item, call
     `update_item`.
   - `title`: the decision in a few words, without the app name.
   - `question` and `options`: each option a short label and, in
     `consequence`, what happens when chosen. Put your recommendation in
     `recommended`.
   - For a `test` round, pass `checks` with 1–50 entries. Give each a stable unique `id`, a `scenario` and an `expected` result. Supply exactly two options, success first and problem second. Omit the recommendation or use index 0. Helm adds the numbered fallback to details. Send only your own introduction when editing details. An update replaces the full checks list if supplied.
   - `why`: one line on why this needs the user and not you.
   - `summary`: 1–3 plain sentences shown above the answer buttons saying what changed, what the user is approving, and your recommendation. Always fill `summary` on `merge`, `design`, `datamodel`, `release`, and `choice` items so the card is readable at a glance.
   - `details`: Markdown with the evidence (what changed, proof, risks). Supports `**bold**`, `` `code` ``, `[links](https://...)`, headings (`##`), bullets, and inline images (`![label](https://...)`). For `design` or UI `merge` items, include rendered screenshots via `![label](https://...)` plus clickable preview `links` — Helm displays them as a visual preview gallery above the answer buttons.
     For a `hands` item, write the steps as numbered lines (`1. `, `2. `),
     each one sentence with its values in place. Mark only what the user
     pastes or types as `` `code` ``: a value in backticks stays in the
     sentence and copies on tap; one over 32 characters gets its own copy row
     right where it is named. Names, environments, folders and menu paths
     (dev, /arcade-club, Settings › API) are plain text or bold.
     A multi-line value goes in a fenced block directly after its step. Keep
     each step on one line: a line under it shows as its own paragraph.
     One command is one value: chain steps that always run together with
     `&&`, or put them in one fenced block, rather than one copy row per
     line. In every kind, a fenced block and a value over 32 characters copy
     whole with one tap.
   - `refs`: the issue, PR, thread or design. A `merge` item needs a `pr` ref
     with its `headSha`; without it, the user cannot approve it.
   - On a `merge` item, set `merges: true` on exactly the one option that
     merges, such as "Mergen". Other kinds never set it.
   - `tier`, `blocksWork`, `estimateMinutes` where you know them.
   - `defaultAfter` (minutes, 30 to 10 080) only when your `recommended`
     option is safe to take without the user: Helm then answers with it after
     the longer of your wait and the matching rule’s wait. The clock starts
     when the item last changed or the rule became applicable, whichever
     came later. Without a matching rule Helm waits for the user. Never on `merge` or
     `release`. `get_item` shows `defaultAnswer`: when Helm will answer, or
     why it will not (`ignored`).
   - `callback.url`: an https URL that wakes you, when you have one, or
     `callback.connectionId`: the id of the user's callback connection,
     taken from `show_connections` (the set-up-a-callback skill).
4. When the user is here, show it with `show_item` so they can answer on the
   card. Otherwise stop and wait (the wait-for-an-answer skill). Do not ask
   the same question in chat too.

## Rules

- One decision per item. Two questions are two items.
- Never invent ids; use the ones Helm returns.
- After a push, `update_item` with the new `headSha`; a merge answer for an
  old head is refused. Any update makes an answer the user is about to give
  fail, so they look again: change an item only when it matters.
- Manage only your own items. A cleanup operator (an agent the user allowed on that callback in Verbindingen) can also retire
  another agent's obsolete request on that callback. Verify the need
  has expired, read `get_item`, then pass its exact `updatedAt` as
  `expectedUpdatedAt` to `resolve_item` with `obsolete` and evidence in
  `note`. Reassess a changed request. Never treat closure as consent.
- When the user answered you directly instead, call `resolve_item` with
  `answeredElsewhere`, so the item leaves their inbox.
