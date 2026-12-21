# Plan and permission: data model (APP-1170)

Approved by Eric on 18 Dec 2026 ("Akkoord", in Helm), with choices 1A, 2A and 3A. Build to this file; a deviation goes back to Eric. Design: [plan-permission_final.md](plan-permission_final.md), round [plan-permission_round1.html](plan-permission_round1.html).

## Summary

- **Two new item kinds, `plan` and `permission`,** added to `ITEM_KINDS`. Both land in Keuzes (`DEFAULT_SECTION = "choice"`).
- **No new table, field or index.** `answers.comment` (optional, up to 4,000 characters) already holds the reason for a deny, a change request or a question.
- **Existing rows stay untouched.** The change only adds two values to a union. No backfill, no migration.

## Items

| Field | `permission` | `plan` |
| --- | --- | --- |
| `title`, `question`, `why` | Set by Helm, in the owner's language | Set by Helm, in the owner's language |
| `options` | Set by Helm: 0 Toestaan, 1 Weigeren | Set by Helm: 0 Akkoord, 1 Pas aan, 2 Vraag terug |
| `recommended` | Empty, so no list offers a one-tap answer | Empty |
| `details` | The tool, its full input and the folder | The full plan (Markdown) |
| `blocksWork` | `true` | `true` |
| `app` | The repository folder name | The repository folder name |
| `refs` | `thread`, provider `claude`, the session id | Same |
| `dedupeKey` | `claude:<session id>:<random id>`, new for each prompt | Same |

The plugin reads `choiceIndex`, never the label. `details` holds at most 20,000 characters. If the command or plan is longer, the plugin posts nothing and the prompt stays in the terminal.

## Who may answer

| Rule | Where |
| --- | --- |
| Only the Helm app answers. An agent's connection is refused. | `APP_ONLY_KINDS` |
| Delegation rules never match these kinds. | `convex/delegation.ts` |
| The agent cannot change a posted item, so the approved text is the text Eric read. | `items.update` refuses both kinds |
| No recent sign-in or Face ID (choice 2A). With 2B, both kinds join `RECENT_SIGN_IN_KINDS`. | `packages/core/src/model.ts` |

## Flow

1. Claude Code asks. The plugin waits 20 seconds (choice 1A), then calls `post_prompt` (`post_item` refuses both kinds; see the final companion).
2. The plugin reads the item with `get_item`: every 2 seconds at first, slowing to 15. Each call is short, so nothing is held open for hours. This replaces the wait tool named in the issue.
3. Helm answers first: the plugin passes the answer to Claude Code and calls `ack_answer`.
4. The terminal answers first: the plugin calls `resolve_item` with `answeredElsewhere`.
5. The session ends: the plugin resolves its open items.

## Risks

- **Secrets in commands.** Helm stores the full command, including a password typed into it.
- **A killed session** cannot close its item. The item stays open until Eric answers it, and that answer then does nothing.
