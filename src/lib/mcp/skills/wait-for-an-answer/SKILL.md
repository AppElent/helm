---
name: wait-for-an-answer
description: Use after posting a Helm item when your work depends on the answer. Covers waiting without polling the user, picking up the answer, and what to do when the user answers in chat instead.
metadata:
  version: "5"
  access: write
---

# Wait for an answer

1. When the user is here, show the item with `show_item`, or ask it in the
   chat with `ask_item` where the client can ask (it says `asked: false`
   when it cannot). Never pick an option yourself.
2. Otherwise stop working on what depends on the answer and say so in one
   line, with the item's Helm link. Carry on with work that does not depend
   on it.
3. Get woken instead of polling, by a task or by a callback:
   - **Task.** `post_item` with `options`, `blocksWork: true` and no
     `callback` starts an MCP task when your client supports it. Claude Code
     does not, interactive or `claude -p`, nor does every claude.ai chat: in
     Claude Code, always post with a `callback`. You have a task only when
     `post_item` started one; when it returned the item, nothing wakes you. Your client follows the task
     and gives you the answer. This is enough while your session stays open
     or is resumed. A client can stop following after some days: then use
     `get_item` or `list_answers`.
   - **Callback.** Post with `callback` (see the set-up-a-callback skill)
     when your session ends before the answer comes, when something else has
     to pick it up (a T3 thread, another host), or when your client has no
     tasks. A post with a callback never starts a task.
   - With neither, check at most every few minutes with `get_item`, and only
     while you have nothing else to do.
4. When a task result or `get_item` gives an `answer`, follow the process-answers skill:
   act on it, then `ack_answer`. A task result holds no notes: read the item
   once with `get_item` for waiting notes before you act on its answer.
5. While you wait, the user can send a note without choosing an answer: a
   question, disagreement with the task, or extra context. `get_item` shows
   it in `notes` with `waiting: true`, and `list_answers` in its `notes`.
   No callback or task result fires for a note, so look for notes whenever
   you check the item. Follow the process-answers skill for it (respond with
   `update_item`, then `ack_note`) and keep waiting for the answer.
6. The item can close without an answer: `withdrawn` or `resolved` means
   nobody will answer it, and its task ends as cancelled. Stop waiting and
   tell the user what you do now.

## Rules

- Do not repeat the question in chat while it waits in Helm. If the user
  answers you in chat anyway, act on that and call `resolve_item` with
  `answeredElsewhere`.
- Changing the item with `update_item` while the user is looking makes their
  answer fail so they look again. Change it only when the facts changed.
- A task's id is the item's id. Use it with `show_item`, `update_item` and
  `resolve_item`; `list_open_items` finds it when your client does not show
  it. A task result holds the `answer`; read the item again only for its
  waiting notes (step 4).
- Cancelling a task withdraws the question from the user's inbox. Leave the
  task running while you still want the answer. Your client can also cancel
  it, for example when the user stops it. The same `dedupeKey` then returns
  the closed item: to ask again, post with a new `dedupeKey`.
- When the user reopens an answered item, its finished task does not report
  the second answer. `list_answers` does.
- For merge, release, design and datamodel, `show_item` directs the user
  to Helm. Their rule may also let another agent answer on their behalf.
