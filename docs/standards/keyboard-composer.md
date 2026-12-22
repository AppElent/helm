---
type: standard
kind: pattern
description: Read when adding or changing quick creation in a composer pinned to the keyboard.
version: 2.0.0
applies_to: [mobile]
---

# Keyboard composer

A **keyboard composer** (NL: toetsenbordcomposer, `KeyboardComposer` in code) creates items fast, several in a row, with a few details set before saving. Builds on [editors](editors.md) (draft scope, commit rules) and [mobile design](mobile-design.md). Also read [anatomy](keyboard-composer/anatomy.md) (layout, gestures, accessibility, platforms), [undo](keyboard-composer/undo.md), and [adoption](keyboard-composer/adoption.md) (reference, verification).

## Rules

### When to use it

- Use it for new items that start as one line with a few optional details.
- Many required fields, cross-field validation, nested navigation, or editing take a full form, which All details opens. Plain text edited in place, with no details, takes an inline row.
- A screen never offers a composer and an inline add row for the same kind of item.
- Every entry point on a screen opens the one composer, with the same preset and draft; the screen owns `open`. Hide the add control while any editor is up, and where the person cannot write.
- **Default:** a floating add button opens it; a list filled in bursts may pin a bar to its bottom instead. Content leaves room under either.

### Save

- Return in the title or Send saves; when the title leads to a body (a note), Return moves to the body.
- Save keeps the composer open: clear it before the answer arrives, focus the title, keep the context (list, calendar, preset date), clear other details. A landed save gives a haptic. **Default:** briefly highlight the new row.
- A draft carries one save key, sent as the create's idempotency key and deduped by the server. Guard a second Return on the client too.
- From its first send the key belongs to exactly what was sent, and a retry replays that unchanged: a server that already made the item answers the old row and ignores newer content. When the outcome is unknown and the person edits the restored draft, replay what was sent, then apply the edits as an update to the row it answers, kept until that lands. Only a refusal that certainly wrote nothing lets the edited draft be a new create, under a new key.
- A failed save never overwrites what is being typed: if nothing was typed since, restore it with a notice; otherwise ask Try again or Discard. One alert at a time: iOS loses the second.
- Item saved but a detail failed: keep the item, offer only that detail again.
- Offline, never queue the save silently: say it was not sent and keep the draft.
- All details keeps everything entered: hand the draft to the full form and forget it here only once the form has it, or save first and open the new item, fields held still while that save is pending.
- Add Undo only with the server support in [undo](keyboard-composer/undo.md).

### Close and drafts

- Scrim tap, swipe down, Android Back, and the app closing its sheets (such as for an incoming share) all close without confirmation and keep the draft. Dismissing just the keyboard does not. A composer closed for a share does not reopen itself.
- A draft lives in memory until saved or the app is killed, under account, workspace (such as a household) and place. Keep it only when something differs from the preset.
- Forget a sent draft by its save key when it lands or is discarded; a newer draft stays. One restored and edited since sending is forgotten only when the update carrying the edits lands or the person discards it. A composer reopened while that save is pending waits for it.
