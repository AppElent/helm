# A note without an answer: final design companion

APP-1833, 24 Dec 2026. Eric wants to send a remark on an item (a question, disagreement with the task, extra context) without pressing an answer button; today he misuses "Probleem" for it. The owner settled this design under the factory's Decisions rule: the issue names the model ("stored apart from the answer"), and nothing in it calls for Eric's choice. It reuses the existing note field and item page, so it was built without a separate study. Screenshots of the result: [notes/result/](notes/result/).

## Behaviour

- **One field, two ways to send (web and iOS).** The note field under the answer buttons stays where it is. Below it sits a secondary button, "Alleen notitie sturen" ("Send note only"). With text in the field, it sends the text as a note and the item stays open and unanswered. Pressing an answer button still sends the text with that answer, exactly as before (situation 4).
- The button is off while the field is empty or a note is being sent, and no answer to the item starts while a note is on its way, also after leaving and reopening the item. After sending, the field clears, unless a newer text was typed meanwhile, and the note appears under "Notities". A failed send keeps the text in the field and says why under the button.
- The button is hidden while an answer to the item is in its undo window (also after "+ notitie"), asks for a sign-in, or is being sent: the text then travels with that answer, and a note on its own would leave the answer to commit later.
- **Where it shows.** Only on open items that an agent posted through MCP and that are not Claude Code prompts (`plan`, `permission`) or Helm's own rule reviews: those have no agent that reads notes. `acceptsNotes` in `@helm/core/model` is the one rule; Convex enforces it too.
- **Notes block ("Notities").** On the item page, and on the answer's page in Geschiedenis once the item was answered, whenever the item has notes: oldest first, each with its text, time and state:
  - "Wacht op agent" (waiting): no agent has read it yet.
  - "Gelezen door agent" (read): an agent listed it through MCP.
  - "Afgehandeld door agent" (handled): the agent acknowledged it with `ack_note`; its reply, when given, shows under the note as "Agent: <reply>".
  This block is the item's history for notes (situations 1, 2, 5).
- **Several notes** each get their own row and reach the agent in order (situation 5).
- **Limits.** A note has at most `LIMITS.comment` characters; an item holds at most `USER_LIMITS.notesPerItem` (20) notes, so one item cannot fill the store.

## Data model

A new table, `notes`, apart from `answers`, so a note never takes the item's one current answer and never starts deliveries:

| Field | Meaning |
| --- | --- |
| `owner`, `itemId` | Whose item, and which |
| `text` | The note, trimmed, at most `LIMITS.comment` |
| `at` | When Eric sent it |
| `waiting` | True until an agent acknowledges it |
| `clientId` | The connected app that posted the item, for `list_answers` `mine` |
| `fetchedAt` | First time an agent listed it through MCP |
| `ack` | `{ result?, clientId?, at }`: the agent's reply after acting on it |

Only the user in the Helm app adds notes (`notes.add` refuses connected apps). Indexes mirror the answer stream: `by_item_at`, `by_owner_at`, `by_owner_waiting_at`, `by_owner_client_waiting_at`, `by_owner_client_at`. Account export and deletion include the table (`convex/lib/accountData.ts`). Each note writes an audit row (`noted`, then `noteAcknowledged`).

## MCP contract (additive)

- `list_answers` returns `notes` beside `answers`: the same `state`, `since`, `mine` and `limit` apply, each note with its item. Existing callers that read only `answers` keep working.
- `get_item` returns `notes`: every note on the item, oldest first, each with `waiting`.
- New tool `ack_note` (`noteId`, optional `result`): the agent reports it acted on the note, once. Only the connected app that posted the item may acknowledge (or the cleanup operator, with evidence in `result`); unlike `ack_answer`, the user's own Helm session cannot, so a reply always comes from an agent. A second acknowledgement fails with `noteDone`. Agents handle only notes with `waiting: true`; `get_item` also returns the acknowledged ones as history. The usual reply is to update the item with `update_item` and acknowledge with a short `result` that Eric reads under his note.
- No callback fires for a note in this version: the item's callback body is `helm.item.answered` with an `answerId`, and receivers expect exactly that. Agents see notes on their next answer pass. A wake-up for notes is follow-up work.

The `process-answers` and `wait-for-an-answer` skills describe notes without a choice.

## Copy

In `messages.item.notes` in [packages/core/src/messages/item.ts](../../packages/core/src/messages/item.ts), Dutch and English; the iPhone catalog reuses them.
