# Prepare in T3: final design companion

> Superseded on 16 Dec 2026 by [open-in-t3_final.md](open-in-t3_final.md) (APP-1208). Only the card's place and look still apply.

Approved on 4 Dec 2026 (APP-1099): "Goedkeuren", choices 1A, 2A and 3A as recommended. Eric delegated the review to the Head of Engineering. Build from this file. Use [prepare-in-t3_final.html](prepare-in-t3_final.html) as the visual reference. The deciding round is [prepare-in-t3_round1.html](prepare-in-t3_round1.html), also at [claude.ai](https://claude.ai/artifact/1wTSvJBDQSvvqGuSx7UZnL).

This extends the item detail in [helm_final.md](../helm_final.md#item-detail-w1-right-w2-right-p2-p3). Everything not named here stays as that companion says.

## Decisions

| Question | Decision | Rejected |
| --- | --- | --- |
| Where the action lives | **1A:** its own card, "Samen afmaken in T3", directly under the steps and above the note and the answers. | B: a "T3" button in the navigation bar. C: a "Thread voorbereiden" row in Links. |
| When the thread is ready | **2A:** one button, "Kopieer en open thread", plus a separate copy-only icon button. | B: two separate buttons, "Open thread" and "Kopieer prompt". |
| No T3 connection | **3A:** the card shows the line "Nog geen T3-verbinding." and the link "Koppel T3 bij Verbindingen". It has no button. | B: hide the card. |

**Spike 2b.** The T3 MCP creates an idle thread with `t3_thread_launch` and no `message`. It has no field that puts text in the composer without sending it. So the copy path is the build target. The draft variant (state 5) applies only if T3 adds draft support later.

## Where and when

- The card shows only on items of kind `hands` with status open. It never shows on other kinds, and it is hidden once the item is answered. The thread stays in Links.
- Position: after the last step (point 7 in the item detail order), before the "Antwoord" label and the note.
- "Gedaan" stays the main action, filled in amber. The card is secondary: a `surface` card with a `line-2` border, radius 12 (web) or 14 (iOS), and a 30 px icon tile.
- Icon: Lucide `terminal` on web and SF Symbol `apple.terminal` on iOS, stroke 1.75. Use the same glyph as the `thread` ref row. Without a connection, the tile shows Lucide `plug` or SF Symbol `powerplug`.
- Web shortcut: `T` triggers the card's main button, next to `1`–`4` for the answers. Show the `kbd` hint in the button.

## States

| # | State | Tile | Title / subline | Controls |
| --- | --- | --- | --- | --- |
| 1 | Ready to prepare | neutral | "Samen afmaken in T3" / "Thread in {app} met de standaardprompt. Start pas als jij verstuurt." | Secondary button with the terminal icon, "Voorbereiden in T3" |
| 2 | Preparing | accent-soft | "Samen afmaken in T3" / "Thread wordt gemaakt in {app}. Meestal binnen een minuut." | Disabled button with a spinner, "Voorbereiden…". A second tap does nothing. |
| 3 | Thread ready (copy path) | accent-soft | "Thread klaar" / "{app} · nog niet verstuurd", plus an ok chip "klaar" | The prompt preview (`surface-2`, 3 lines, then fade). The accent-outlined button "Kopieer en open thread" with an external-link icon. An icon button that only copies, labelled "Kopieer prompt" (web shows the label, iOS shows only the icon with that accessibility label). |
| 4 | After "Kopieer en open" | — | Toast "Prompt gekopieerd", subline "T3 opent de thread. Plak en verstuur." | Opens the `t3-thread://` link. On web, the copy-only button flips to a check and "Gekopieerd" for 2 s. |
| 5 | Thread ready (draft path, later) | accent-soft | "Thread klaar" / "Prompt staat klaar, nog niet verstuurd." plus "klaar" | One button, "Open thread". No preview, no copy. |
| 6 | Failed | neutral | "Samen afmaken in T3" plus a danger callout: "**Voorbereiden lukte niet.** T3 gaf binnen een minuut geen thread terug. Er is niets verstuurd." | Button "Opnieuw" with a retry icon. |
| 7 | No T3 connection | plug | "Samen afmaken in T3" / "Nog geen T3-verbinding. **Koppel T3 bij Verbindingen**" (link, accent-text) | None. The link opens Instellingen › Verbindingen. |
| 8 | Offline (iOS) | neutral | "Samen afmaken in T3" / "Kan pas als je weer verbinding hebt." | Disabled button at 45 % opacity. The usual offline banner shows above. |
| 9 | Long title | — | The title wraps in the detail. The prompt preview clips after 3 lines. | As in state 3. |

- **Thread in Links.** When the thread ref arrives, it also appears in Links as the `thread` row ("Thread", subline "t3 · {thread title}"). The row is tinted `accent-soft` until it is first opened on that device.
- **Timeout.** When no thread ref arrives within 60 s of the request, the card moves to state 6.
- **Idempotency.** When a thread ref already exists, the card opens in state 3, never state 1.
- **Accessibility.** The card is one group, labelled by its title. Status changes are announced (iOS `accessibilityLiveRegion` equivalent, web `aria-live="polite"`). Controls are at least 44 pt on iOS.

## Copy

Every string goes in [packages/core/src/messages.ts](../../packages/core/src/messages.ts).

| Key (suggested) | NL | EN |
| --- | --- | --- |
| `item.t3.title` | Samen afmaken in T3 | Work it through in T3 |
| `item.t3.idleBody` | Thread in {app} met de standaardprompt. Start pas als jij verstuurt. | A thread in {app} with the standard prompt. It starts only when you send. |
| `item.t3.prepare` | Voorbereiden in T3 | Prepare in T3 |
| `item.t3.preparing` | Voorbereiden… | Preparing… |
| `item.t3.preparingBody` | Thread wordt gemaakt in {app}. Meestal binnen een minuut. | Creating the thread in {app}. Usually within a minute. |
| `item.t3.readyTitle` | Thread klaar | Thread ready |
| `item.t3.readyBody` | {app} · nog niet verstuurd | {app} · not sent yet |
| `item.t3.readyChip` | klaar | ready |
| `item.t3.copyAndOpen` | Kopieer en open thread | Copy and open thread |
| `item.t3.copy` | Kopieer prompt | Copy prompt |
| `item.t3.copied` | Gekopieerd | Copied |
| `item.t3.copiedToast` | Prompt gekopieerd | Prompt copied |
| `item.t3.copiedToastBody` | T3 opent de thread. Plak en verstuur. | T3 opens the thread. Paste and send. |
| `item.t3.draftBody` | Prompt staat klaar, nog niet verstuurd. | The prompt is ready, not sent yet. |
| `item.t3.open` | Open thread | Open thread |
| `item.t3.failedTitle` | Voorbereiden lukte niet. | Preparing failed. |
| `item.t3.failedBody` | T3 gaf binnen een minuut geen thread terug. Er is niets verstuurd. | T3 returned no thread within a minute. Nothing was sent. |
| `item.t3.retry` | Opnieuw | Try again |
| `item.t3.noConnection` | Nog geen T3-verbinding. | No T3 connection yet. |
| `item.t3.connect` | Koppel T3 bij Verbindingen | Connect T3 in Connections |
| `item.t3.offline` | Kan pas als je weer verbinding hebt. | Available once you are back online. |

The prompt text itself is item data, written by the T3 task from the standard prompt in developer-home (`agents/briefs/manual-item.md`). Helm shows it as is and never translates it.

## Bindings

- **Web:** [src/features/item/ItemDetail.tsx](../../src/features/item/ItemDetail.tsx), after the hands steps.
- **iOS:** [apps/mobile/src/features/items/detail/item-detail-screen.tsx](../../apps/mobile/src/features/items/detail/item-detail-screen.tsx), after the steps. Copy with `expo-clipboard`, open the link with `Linking.openURL`.
- **The state comes from the data model**, which is still pending on APP-1099 ("Data model" section): the start request with its status (`pending`, `ready`, `failed`), its error and timestamp, the thread ref, and the filled-in prompt. The card maps to it like this: no request → 1, `pending` → 2, a thread ref plus a prompt → 3, `failed` or timed out → 6. Without a "T3 start" callback connection, the card is in state 7.
- **Tokens:** only existing Helm tokens (`surface`, `surface-2`, `line-2`, `accent-soft`, `accent-line`, `accent-text`, `ok`, `danger`). No new tokens.

## Open runtime questions

- Whether `t3-thread://` links can carry draft text. If T3 adds this, switch to state 5 and drop the copy path. The design already covers it.
- Whether the web opens `t3-thread://` when T3 is not installed. The fallback is the thread's web URL, when T3 offers one.
