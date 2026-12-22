---
type: standard
kind: pattern
version: 1.0.0
applies_to: [mobile, backend]
description: Read when adding Undo to a keyboard composer, or when its saves touch rows other people share.
---

# Keyboard composer undo

Undo and shared-row rules for the [keyboard composer standard](../keyboard-composer.md).

- The server decides. Never compute a shared value or an undo from what this screen last showed. Where a create or change shares a row with others, the mutation answers what it did: whether it created the row, and the amount before and after.
- Add to an amount with a server-side increment. Set one conditionally on the value the person saw. Undo one conditionally on a revision or operation id the server keeps for it as well as the value: the value alone cannot tell that somebody changed it and changed it back. On a refusal, leave the other person's change and treat the undo as done for that part.
- Undo takes back one item at a time, newest first, and only what that save did. It removes a row other people can change, the new item included, only when that save created it and nobody else has added to, kept, flagged or edited it since, even when the row looks the same again. The server checks that and deletes in one mutation, from what it records on the row, such as a revision and who else added it; never send a plain delete. A person who leaves or deletes their account is taken out of that record.
- Send writes to one item in turn. Undo waits for writes of ours to the same item, and one undo per item runs at a time. If its data has not loaded, or it fails, say so and keep the Undo.
- New arguments and fields are optional, and a call without them gets the answer it always got; a richer answer is opted into, so installed apps keep working. The backend deploys first, and a schema rollback keeps the new optional field.

## Verify

Server tests: two people add, change and undo the same item in both orders; A adds, B changes the amount and changes it back, and A's Undo leaves it; B edits or flags A's new row, also when reversed, and A's Undo leaves it; a call without the new arguments answers as before. Tests that run mutations one after another do not prove interleaving; that rests on the database's transactions.
