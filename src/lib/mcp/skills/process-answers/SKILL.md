---
name: process-answers
description: Use when Helm woke you with a callback, or to check which of the user's answers you still have to act on. Covers reading answers, acting on them and reporting back with ack_answer.
metadata:
  version: "2"
  access: read
---

# Process answers

1. Read what waits:
   - After a callback, call `get_item` with its `itemId`. The callback body
     only says that there is an answer; trust what `get_item` returns.
   - Otherwise call `list_answers` with `mine: true` for the answers to items
     you posted that no agent acknowledged yet.
2. For each answer, do what the chosen option (`choice`, `choiceIndex`) says.
   Read the `comment` first. For `via: "delegate"`, it explains the choice
   made by `delegate` under the user's rule. Check any separate requirement
   for personal approval before acting.
3. Report back with `ack_answer`: `done` with a short `result` ("Merged as
   abc123"), or `failed` with why. The user sees it in Helm. Each answer is
   acknowledged once. A read-only connection cannot acknowledge; tell the
   user what you did instead.

## Rules

- Act only on answers to your own items unless the user asked otherwise.
- An answer marked `superseded` was taken back in Helm; do not act on it.
- When acting fails, acknowledge `failed` and say what the user can do.
