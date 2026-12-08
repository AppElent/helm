# T3 start in Connections: final design companion

Approved on 8 Dec 2026 (APP-1209): "Goedkeuren", choices 1A and 2A as recommended. Build from this file. Use [t3-start_final.html](t3-start_final.html) as the visual reference. The deciding round is [t3-start_round1.html](t3-start_round1.html), also at [claude.ai](https://claude.ai/artifact/AXwzXvCHJMwWcYru524kmJ), with screenshots in [round1/](round1/).

Since helm#31, the "Samen afmaken in T3" card ([prepare-in-t3_final.md](../item/prepare-in-t3_final.md)) needs one callback connection marked as the **T3 start** (`connections.purpose = "threadStart"`). Today that is only possible with the internal `connections:setPurpose`. This design puts the switch on the callback itself, in Instellingen › Verbindingen (W5 on web, V1 on iOS in [helm_final.md](../helm_final.md)). Only the Callbacks group changes. Issues, Code and Errors stay as that companion says.

## Decisions

| Question | Decision | Rejected |
| --- | --- | --- |
| The control | **1A:** a "T3-start" switch on every callback. Web: at the right of the row, with the label before it. iOS: its own indented row under the callback. When on, the callback gets the amber chip "T3-start" and the line "Voorbereiden in T3 stuurt hierheen". | B: one picker row "T3-start: {webhook} ›" above the callbacks. |
| A second callback is turned on | **2A:** the mark moves in one step. Toast "T3-start is nu {naam}", subline "{oude naam} krijgt geen startverzoeken meer.", and "Ongedaan maken". | B: refuse, with "Zet eerst T3-start bij {naam} uit." |

## Who gets a switch

- Every connection with `kind: "callback"`. Per-item callbacks (from the agent) get none; they stay in the line "Per item, van de agent".
- The switch is the same component as the Meldingen switches: web 36×22, iOS the system `Switch` (51×31), on-colour `ok`.
- Icon of a callback: Lucide `terminal` on web, SF Symbol `apple.terminal` on iOS, stroke 1.75. The empty state uses Lucide `webhook`.

## States

Board labels: W10–W10j (web), V8–V8i (iOS).

| # | State | Web | iOS |
| --- | --- | --- | --- |
| 1 | One T3 start | W10: chips "Actief" + amber "T3-start", line "Voorbereiden in T3 stuurt hierheen" in `accent-text`, switch on. Other callbacks: switch off. | V8: callback row with the "Actief" chip; under it the row "T3-start", subline in `accent-text`, switch on. |
| 2 | No T3 start yet, callbacks exist | W10a: all switches off. Footer: "Zet T3-start aan bij de webhook die T3-threads maakt. Zonder T3-start kan Helm geen thread voorbereiden." | V8a: the same text before the group footer. |
| 3 | Saving | W10b: the switch sits halfway, with a spinner before the label, and does not react. Other switches stay usable; the last tap wins. | V8b: spinner before the switch. |
| 4 | Moved (2A) | W10c: the new one is on, the old one off. Toast "T3-start is nu {naam}" / "{oude naam} krijgt geen startverzoeken meer." / "Ongedaan maken" (5 s, as with answers). Undo puts the old one back. | V8c: the same toast. |
| 5 | Turned off | W10d: no confirmation. Toast "Geen T3-start meer" / "Voorbereiden in T3 wacht tot je er een kiest." / "Ongedaan maken". The footer of state 2 appears. The card on manual items goes to its state 7. | As web. |
| 6 | Failed | W10e: the switch jumps back. Toast with the alert icon in `danger`: "T3-start opslaan lukte niet." / "Probeer het opnieuw." No undo. | V8d: as web. |
| 7 | Revoked callback | Switch off and greyed (40 %), line "ingetrokken op {datum}, kan geen T3-start zijn", chip "Fout". | V8: the callback row has no T3-start row under it. |
| 8 | The T3 start was revoked | W10f: line "was T3-start · ingetrokken op {datum}" in `danger`; the footer of state 2. It no longer counts (the server already ignores revoked callbacks) and the card goes to state 7. | V8e: the same red subline. |
| 9 | No callback | W10g: the group shows "Nog geen webhook" / "Voor Voorbereiden in T3 heb je een webhook nodig die T3-threads maakt." and the primary button "+ Webhook", which opens "+ Verbinding" at step 2, Callbacks. | V8g: "Webhook toevoegen" opens the web, as V1 does today. |
| 10 | From the card | W10h: the link "Koppel T3 bij Verbindingen" in card state 7 opens Verbindingen scrolled to Callbacks; the group is outlined in `accent-line` with an `accent-soft` ring for 2 s. | Flow board: card state 7 → V8 highlighted → back on the item, card state 1. |
| 11 | Offline | — | V8f: switches off at 45 %, the usual offline banner above. |
| 12 | English | W10i | V8h |
| 13 | Narrow web (390) | W10j: the switch drops under the text, full width, after a dashed `line` rule. | — |
| 14 | Larger text | — | V8i: Dynamic Type XL; lines wrap, the switch stays at the right. |

- **Accessibility.** Web: `role="switch"`, `aria-checked`, label "T3-start voor {naam}". iOS: the whole row is the switch, label "T3-start", value on/off, hint "Voorbereiden in T3 stuurt naar {naam}". Status changes are announced (web `aria-live="polite"`). Targets are at least 44 pt on iOS.

## Copy

Every string goes in [packages/core/src/messages/settings.ts](../../packages/core/src/messages/settings.ts), under `connections`. Existing keys (`status`, `signedSecret`, `revokedOn`, the per-item line) stay.

| Key (suggested) | NL | EN |
| --- | --- | --- |
| `connections.t3Start.label` | T3-start | T3 start |
| `connections.t3Start.line` | Voorbereiden in T3 stuurt hierheen | Prepare in T3 sends here |
| `connections.t3Start.a11yLabel` | T3-start voor {name} | T3 start for {name} |
| `connections.t3Start.a11yHint` | Voorbereiden in T3 stuurt naar {name} | Prepare in T3 sends to {name} |
| `connections.t3Start.revoked` | ingetrokken op {date}, kan geen T3-start zijn | revoked on {date}, cannot be the T3 start |
| `connections.t3Start.wasRevoked` | was T3-start · ingetrokken op {date} | was the T3 start · revoked on {date} |
| `connections.t3Start.none` | Zet T3-start aan bij de webhook die T3-threads maakt. Zonder T3-start kan Helm geen thread voorbereiden. | Turn on T3 start for the webhook that creates T3 threads. Without a T3 start, Helm cannot prepare a thread. |
| `connections.t3Start.moved` | T3-start is nu {name} | The T3 start is now {name} |
| `connections.t3Start.movedBody` | {previous} krijgt geen startverzoeken meer. | {previous} gets no start requests anymore. |
| `connections.t3Start.off` | Geen T3-start meer | No T3 start anymore |
| `connections.t3Start.offBody` | Voorbereiden in T3 wacht tot je er een kiest. | Prepare in T3 waits until you pick one. |
| `connections.t3Start.failed` | T3-start opslaan lukte niet. | Could not save the T3 start. |
| `connections.t3Start.failedBody` | Probeer het opnieuw. | Try again. |
| `connections.t3Start.emptyTitle` | Nog geen webhook | No webhook yet |
| `connections.t3Start.emptyBody` | Voor Voorbereiden in T3 heb je een webhook nodig die T3-threads maakt. | Prepare in T3 needs a webhook that creates T3 threads. |
| `connections.t3Start.emptyAction` | + Webhook | + Webhook |
| `connections.t3Start.emptyActionIos` | Webhook toevoegen | Add webhook |
| (existing) undo | Ongedaan maken | Undo |

{name} is the connection's display name, such as "Webhook · OpenBot".

## Bindings

- **Web:** [src/features/settings/Connections.tsx](../../src/features/settings/Connections.tsx), `ConnectionRow` for callbacks, plus the Callbacks group footer and empty state.
- **iOS:** [apps/mobile/src/features/settings/connections/connections-screen.tsx](../../apps/mobile/src/features/settings/connections/connections-screen.tsx), the callback row plus an indented switch row.
- **Card link:** "Koppel T3 bij Verbindingen" (card state 7) navigates to Verbindingen with the Callbacks group as target (web: hash `#callbacks`; iOS: a route param), which triggers the 2 s highlight.
- **Tokens:** only existing Helm tokens (`surface`, `surface-2`, `line`, `line-2`, `accent-soft`, `accent-line`, `accent-text`, `ok`, `danger`). No new tokens.

## Server behaviour

- **Data model:** no change. `connections.purpose` already exists.
- **New public mutation** (for example `connections.setThreadStart`, args `connectionId`, `on`). It resolves its caller through [convex/lib/auth.ts](../../convex/lib/auth.ts) and checks that the row is the caller's own callback.
- **Turning on (2A):** in the same mutation, clear `purpose` on every other callback of the owner that has `"threadStart"`, then set it on this one. The server keeps at most one per owner. A revoked callback cannot be turned on (`invalidInput`).
- **Turning off:** clear `purpose` on this row.
- **Undo** calls the same mutation for the previous connection (2A move back), or with `on: true` after a turn-off.
- **Internal `setPurpose`** stays internal or uses the same helper. Its current "refuse a second one" rule is replaced by the move.
- Start requests already in flight stay with their callback.
- **A revoked T3 start does not count.** The resolver for "Prepare in T3" already ignores revoked callbacks, so the card shows state 7.

## Open runtime question

- Whether the server clears `purpose` when a T3-start callback is revoked, or only ignores it. The design assumes it is only ignored, so the row can show the red "was T3-start". Suggested for the build: keep it on revoke, and clear it on revoked rows as part of the turn-on mutation, so "was T3-start" disappears once a new one is chosen.
