---
type: standard
kind: pattern
version: 1.0.0
applies_to: [mobile]
description: Read when adopting the keyboard composer from the reference app, or verifying one.
---

# Keyboard composer adoption

Steps and checks for the [keyboard composer standard](../keyboard-composer.md).

## Reference

Gather's phone app. It is not distributed: copy the shell into the app and bind it to the app's tokens, strings and icons.

| Part | Source in [`apps/mobile/src`](https://github.com/AppElent/gather/tree/main/apps/mobile/src) |
| --- | --- |
| Shell, add button | `ui/keyboard-composer.tsx` |
| Drafts, save keys, pending saves | `ui/composer-drafts.ts` |
| Drag thresholds and outcomes | `ui/composer-gestures.ts` |
| + menu, date and time panels | `ui/composer-menu.ts`, `ui/composer-panel.tsx` |
| Task: typed recognition, saves before All details | `modules/tasks/AddTaskComposer.tsx` |
| Note: title then body, one toggle chip, no + | `modules/notes/AddNoteComposer.tsx` |
| Event: several entry points, hands its draft to the form | `modules/calendar/AddEventComposer.tsx` |
| Grocery item: bar, one size, completions, status, Undo | `modules/tasks/GroceryComposer.tsx` |

Designs: [task, note and event](https://github.com/AppElent/gather/blob/main/designs/tasks/quick-add_final.md), [grocery item](https://github.com/AppElent/gather/blob/main/designs/groceries/composer_final.md). Where a design and the standard differ, the standard holds.

Do not copy these gaps from the reference:

- The task and grocery kinds show failed-save alerts without queueing them, and only the event kind checks for offline.
- The task, note and event kinds restore a failed draft editable under the key it was sent with.
- Grocery Undo of an amount checks its value only, not a revision.
- Grocery Undo of a new item is a plain delete, whatever others did to it. Undo of a staple checks whether it is flagged now and who else added it, so a flag set and cleared again does not stop it.
- A note added to an open grocery item is computed on the phone.

## Steps

1. Copy the shell and its tests; add one `<Kind>Composer` with a pure draft module (empty, dirty, next, composed).
2. Make the create mutation dedupe on the save key before wiring Save.
3. Add Undo only with the [server support](undo.md); without it, leave Undo out.

Candidate adoptions (Gather shared cost and planned meal, Foundry one-off diary entry and workout note) are not scheduled; each needs its own issue and an approved design.

## Verify

- Unit tests: drag outcomes, draft rules (empty, dirty, next, forget by key), menu symbols.
- Component tests: a second Return makes one item; a retry reuses the key and content; a create that landed with its answer lost and is then edited keeps the edits; failure while typing the next item; close mid-save and reopen.
- Server tests when the kind has Undo: [undo](undo.md#verify).
- When mutation arguments or responses change: a call without the new arguments answers as before.
- iOS, keyboard up: drag from the handle, beside it and from the title; chips scroll; the list behind stays put on open, typing and close; a date pick closes; close by scrim, swipe and share, then reopen with the draft. Check drags with a finger on an iPhone: a simulator pointer hits a target a fingertip misses.
- Light and dark, the smallest phone, largest text, each app language, VoiceOver, Reduce Motion, offline.
