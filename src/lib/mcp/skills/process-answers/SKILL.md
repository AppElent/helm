---
name: process-answers
description: Use when Helm woke you with a callback, or to check which of the user's answers and notes you still have to act on. Covers reading answers and notes, acting on them and reporting back with ack_answer and ack_note.
metadata:
  version: "7"
  access: read
---

# Process answers

1. Read what waits:
   - After a callback, call `get_item` with its `itemId`. Trust its current
     state before acting. A `helm.item.reversed` callback means the user
     withdrew the specified `answerId` with Decide later. Stop acting on
     that answer and do not acknowledge the withdrawal. If the item is
     open, wait for a new answer.
   - Otherwise call `list_answers` with `mine: true` for the answers and
     notes on items you posted that no agent acknowledged yet.
2. Find the waiting notes first. A note is a remark the user sent without
   choosing an option: a question, disagreement with what you asked, or
   extra context. It is not an answer: nothing was merged or approved.
   Handle only notes with `waiting: true`: `get_item` returns the item's
   whole history as `notes`, and `list_answers` returns
   `notes: [{ note, item }]`, with acknowledged ones too under
   `state: "all"`.
3. For each answer, read the waiting notes on its item and its `comment`
   before you act: a note can change what the user wants done. Then do what
   the chosen option (`choice`, `choiceIndex`) says. For `via: "delegate"`,
   the `comment` explains the choice made by `delegate` under the user's
   rule. `via: "default"` means Helm took your recommendation after the
   wait. Check any separate requirement for personal approval before acting.
   An answer with `reverses` replaces one the user reversed: act on the new
   choice, even when you already acted on the old one (`get_item` lists the
   old one under `reversed`). After a reversal with "decide later", the item
   is open again and you get a new answer when the user gives one.
   For a test with `answer.checkResults`, read each snapshot by its stable `id`, including `scenario`, `expected`, `result` (ok or problem) and optional `comment`. An absent list means an overall response only. Never infer individual passes from it.
4. Report back with `ack_answer`: `done` with a short `result` ("Merged as
   abc123"), or `failed` with why. The user sees it in Helm. Each answer is
   acknowledged once. A read-only connection cannot acknowledge; tell the
   user what you did instead.
5. Handle each waiting note, oldest first:
   - Check the item's `status` first. While it is `open`, respond in the
     item: change it with `update_item` (answer the question in `details` or
     `summary`, adjust the options, or rewrite the request), or do the work
     the note asks for first.
   - When the item was answered or closed, do not update or resolve it: you
     took the note into account with the answer in step 3.
   - Then call `ack_note` with the note's id and a one-line `result`, such
     as "Antwoord in de details gezet". The user reads it under the note.
     Each note is acknowledged once.
   - When the note says the open item is wrong altogether, resolve or
     withdraw it with `resolve_item` and acknowledge the note.

## Rules

- Act only on answers to your own items unless the user asked otherwise.
- A cleanup operator (an agent the user allowed on that callback in Verbindingen) can also acknowledge another agent's answer on
  that callback. First verify that the effect really happened, then
  send `done` with the evidence in `result`, one answer at a time. Never carry
  out the answer again, and never acknowledge one that was only handed over.
- An answer marked `superseded` or `reversed` was taken back in Helm; do not
  act on it. `list_answers` with `state: "all"` keeps reversed answers, so
  you can see one was taken back.
- Never treat a note as a choice. Wait for the user's answer as before.
- When acting fails, acknowledge `failed` and say what the user can do.
