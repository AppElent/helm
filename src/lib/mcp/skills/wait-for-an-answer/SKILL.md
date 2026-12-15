---
name: wait-for-an-answer
description: Use after posting a Helm item when your work depends on the answer. Covers waiting without polling the user, picking up the answer, and what to do when the user answers in chat instead.
metadata:
  version: "2"
  access: write
---

# Wait for an answer

1. When the user is here, show the item with `show_item`, or ask it in the
   chat with `ask_item` where the client can ask (it says `asked: false`
   when it cannot). Never pick an option yourself.
2. Otherwise stop working on what depends on the answer and say so in one
   line, with the item's Helm link. Carry on with work that does not depend
   on it.
3. Get woken instead of polling: post with `callback.url` (see the
   set-up-a-callback skill). Without a callback, check at most every few
   minutes with `get_item`, and only while you have nothing else to do.
4. When `get_item` shows an `answer`, follow the process-answers skill:
   act on it, then `ack_answer`.
5. The item can close without an answer: `withdrawn` or `resolved` means
   nobody will answer it. Stop waiting and tell the user what you do now.

## Rules

- Do not repeat the question in chat while it waits in Helm. If the user
  answers you in chat anyway, act on that and call `resolve_item` with
  `answeredElsewhere`.
- Changing the item with `update_item` while the user is looking makes their
  answer fail so they look again. Change it only when the facts changed.
- For merge, release, design and datamodel, `show_item` directs the user
  to Helm. Their rule may also let another agent answer on their behalf.
