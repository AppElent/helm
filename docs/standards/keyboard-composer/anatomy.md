---
type: standard
kind: pattern
version: 1.0.0
applies_to: [mobile]
description: Read when building or changing a keyboard composer's layout, chips, gestures, accessibility, or platform branches.
---

# Keyboard composer anatomy

Rules for the [keyboard composer standard](../keyboard-composer.md).

## Layout

Top to bottom, on a rounded card above the keyboard over a scrim covering header and tab bar:

1. **Handle**: a full-width band that is a button.
2. **Title**, focused on opening, and **expand** when the kind expands.
3. **Body**: shown when the kind is mostly text, otherwise once chosen from +.
4. **Chip row**: **+** if some details are hidden, then always-shown context chips, then each set detail. **Send** ends the row, disabled until the item can be saved.
5. **Status** (what was just added, Undo) and **notice** (a failure), when present.

Completions may sit in a card above; it shrinks and scrolls first.

- The shared shell owns focus, gestures and the + menu's structure and layout, and knows no feature. Each kind supplies its title field, chips, menus, draft and save.
- A chip shows its value when set, else its name. Tapping opens a native menu (keyboard stays up); a set detail's menu ends with Remove. A yes/no detail is a toggle chip without a menu.
- The + menu holds the details not on the row, then All details in its own section. Every item has an SF Symbol, required by the type.
- Highlight typed words that fill a chip. A tapped value takes its words out of the title. Later typing beats an earlier tap. Removing a typed-in chip leaves its words as plain text.

## Expand, drag and panels

- Expanding grows the card to just under the status bar, keyboard up, with a multi-line body and every detail as a chip; collapsing loses nothing.
- A kind whose items need no room does not expand: no expand button; the handle closes the card, keeping the draft.
- The small card drags vertically from **anywhere**: up expands, down closes; a horizontal move scrolls the chips. An expanded card, or one showing a panel, drags by its top band only: down collapses, further down closes. The card follows the finger. Thresholds live in a pure, tested module; ignore cancelled gestures.
- A wheel or calendar replaces the keyboard (it cannot overlay it) under the chips and returns focus to the title on close. Picking a day sets it and closes the calendar; paging months does not. A wheel closes on Done.
- The list behind stays put: no keyboard inset for the composer.

## Accessibility

- Handle and expand are buttons named Expand or Collapse; a one-size card's handle is "Close, the draft is kept". The scrim is Close, + is More details. Every gesture has one of these buttons.
- A set chip reads "Name: value", an unset one its name; a toggle chip is a switch with its state. Send exposes disabled and busy. A notice is an alert.
- Announce status line changes; focus stays in the title.
- With large text, chips grow, the row and completions scroll, and the title wraps. Highlights and expansion follow Reduce Motion.

## Platforms

- iOS is the reference. Use a transparent modal, not a sheet: the card tracks the keyboard, not a detent. Give it its own safe-area provider: a tab screen's bottom inset includes the tab bar.
- Code cannot close an iOS text prompt: a flow closing the composer waits for the answer. Menus that open upward draw their first item nearest the button.
- Android is paused: keep the existing branches (window resizes, pickers are dialogs, a text prompt becomes a panel) and report it untested.
- Web is out of scope: its own controls follow [editors](../editors.md).
