# Setup proposal card: final design companion

Approved by Eric on 8 Dec 2026 (APP-1176): "Goedkeuren", choices 1A, 2A, 3A and 4A as recommended, together with the data model in [APP-1176-data-model.md](APP-1176-data-model.md). Build from this file. Use [setup-proposal_final.html](setup-proposal_final.html) as the visual reference. The deciding round is [setup-proposal_round1.html](setup-proposal_round1.html), also at [claude.ai](https://claude.ai/artifact/CXFYMDtixjiN2zb5szAHgP).

An agent proposes callback connections and routes as one item of kind `setup`. Eric approves with one tap, and Helm applies the change as him. This extends the item detail in [helm_final.md](../helm_final.md#item-detail-w1-right-w2-right-p2-p3), Verbindingen (W5b) and Routes (W6). Everything not named here stays as that companion says.

## Decisions

| Question | Decision | Rejected |
| --- | --- | --- |
| How the change reads | **1A:** a grouped list, Verbindingen then Routes. Each row has a mark and a word (nieuw, gewijzigd, uit) and the same action chips as Routes (W6). An action that goes away is struck through. | B: Nu \| Straks in two columns. C: sentences. |
| The secret of a new callback | **2A:** right after applying, the known "Webhook toegevoegd" sheet (W5b), one per new callback ("1 van 2"). After that, only the last four characters. | B: apply without a secret and make it later in Verbindingen. |
| Changed after the proposal | **3A:** the card reports it live: chip "verouderd", a callout naming what changed, "Goedkeuren" disabled, "Afwijzen" still enabled. Same pattern as "head verschoven" (G2). The server always rechecks on apply. | B: report it only on the tap. |
| Confirming | **4A:** an ordinary answer with the 5 s undo. No Face ID, no recent sign-in. Answerable only in the Helm app. | B: like a merge, with Face ID or a recent sign-in. |

## Where and when

- The item lands in Keuzes (section `choice`), kind `setup`, chip "instellen". The list row has no one-tap button; it opens the item, like Design and Uitrollen. Its subline is "{app} · {n} wijzigingen · {age}". A stale proposal shows the "verouderd" chip in the row.
- Detail order, as always: title, question, Waarom jij, summary, **then the change card**, then the note and the answer. "Goedkeuren" is filled amber, "Afwijzen" grey. Both options are Helm's own, never the agent's.
- Web shortcuts: `1` Goedkeuren, `2` Afwijzen. Web shows a "was: …" side column next to each changed or disabled route, from `before`.
- In another chat app (MCP `show_item`): the summary, the counts ("1 nieuwe verbinding · 1 nieuwe route · 3 gewijzigd · 1 uit"), a lock callout "Instellen keur je goed in de Helm-app." and "Open in Helm". Approving there is impossible.

## The change card

- A `surface` card with a `line-2` border, radius 12 (web) or 14 (iOS). Group headers "Verbindingen" and "Routes" with a right-aligned count ("1 nieuw", "1 nieuw · 3 gewijzigd · 1 uit"). Verbindingen always come first.
- Row marks (22 px, radius 6): `plus` on `ok-soft` in `ok` for nieuw, `pen` on `accent-soft` in `accent-text` for gewijzigd, `power` on `surface-2` in `text-2` for uit. The word chips use the same pairs; the "verouderd" chip is `danger-soft` in `danger`. Each row also has a chip with the word, so colour is never the only signal.
- A new callback row shows its name, its full URL in mono (it may wrap), and "Geheim maakt Helm bij goedkeuren. De agent ziet het nooit."
- Route rows show the route name and the resulting actions as chips. An added action has a `plus` on `ok-soft` in `ok`, semibold; a removed one is struck through on `danger-soft` in `danger`. A disabled route shows "Stuurt niet meer naar {connection}".
- Long proposals: up to 5 rows show, then "Toon alle {n} wijzigingen". Expanded, all rows show.
- VoiceOver and screen readers read each row as one sentence: "Nieuw: route Testen, wekt callback T3 factory."

## States

| # | State | Card | Controls |
| --- | --- | --- | --- |
| 1 | Open | All rows, collapsed after 5. | Note field. "Goedkeuren" (amber, check icon), "Afwijzen". |
| 2 | Expanded, scrolled | All rows. The title moves into the navigation bar. | As 1. |
| 3 | After "Goedkeuren" | As 1. | Undo toast "Goedkeuren · instellen", "Toepassen over 5 s · tik voor notitie", action "Ongedaan". |
| 4 | Applying | As 1. | "Goedkeuren" shows a spinner and "Toepassen…"; "Afwijzen" disabled. A second tap does nothing. |
| 5 | Secret | — | The "Webhook toegevoegd" sheet (iOS) or modal (web) over state 4, one per new callback, with "{i} van {n}", the connection name and host, the mono secret with "Kopieer", the footnote, and "Ik heb het bewaard". |
| 6 | Applied | In Beantwoord. The callback row says "Geheim gekopieerd · eindigt op ··{last4}". | ok callout "**Toegepast** op {date} om {time}. {c} verbinding en {r} routes. Verbindingen · Routes" (links to Instellingen). No answer controls. |
| 7 | Stale (live) | Dimmed. Chip "verouderd" in the header chips. | Accent callout "**Routes zijn veranderd na dit voorstel.** {route} is gewijzigd op {date} om {time}. Goedkeuren staat uit tot de agent opnieuw voorstelt." "Goedkeuren" disabled, "Afwijzen" enabled. |
| 8 | Refused on apply | Becomes state 7. | Danger toast "Niet toegepast", "Routes zijn net veranderd. Er is niets gewijzigd." |
| 9 | Rejected | In Beantwoord, dimmed but readable. | Neutral callout "**Afgewezen** op {date} om {time}. Er is niets veranderd." |
| 10 | Offline (iOS) | As 1. | The usual offline banner. Both buttons disabled. |
| 11 | Long title | The title wraps; the card does not change. | As 1. |
| 12 | English | UI text in English. The agent's title, question and summary stay as written. | As 1. |

The stale callout names the first reason the data model returns: `routeChanged` ("Routes zijn veranderd na dit voorstel." plus the route and time), `connectionChanged` ("Een verbinding is veranderd na dit voorstel." plus its name), `nameTaken` ("Een naam is al in gebruik." plus the name).

## Copy

Every string goes in [packages/core/src/messages](../../packages/core/src/messages) (`item.ts`). The secret sheet reuses the existing `settings.connections.webhook` strings.

| Key (suggested) | NL | EN |
| --- | --- | --- |
| `item.setup.kindChip` | instellen | setup |
| `item.setup.approve` | Goedkeuren | Approve |
| `item.setup.reject` | Afwijzen | Reject |
| `item.setup.approveHint` (web) | Helm voert alle {n} wijzigingen uit als jij. | Helm makes all {n} changes as you. |
| `item.setup.rejectHint` (web) | Er verandert niets. | Nothing changes. |
| `item.setup.connections` | Verbindingen | Connections |
| `item.setup.routes` | Routes | Routes |
| `item.setup.added` | nieuw | new |
| `item.setup.changed` | gewijzigd | changed |
| `item.setup.disabled` | uit | off |
| `item.setup.countAdded` | {n} nieuw | {n} new |
| `item.setup.countChanged` | {n} gewijzigd | {n} changed |
| `item.setup.countDisabled` | {n} uit | {n} off |
| `item.setup.changes` | {n} wijzigingen | {n} changes |
| `item.setup.secretLater` | Geheim maakt Helm bij goedkeuren. De agent ziet het nooit. | Helm creates the secret when you approve. The agent never sees it. |
| `item.setup.secretKept` | Geheim gekopieerd · eindigt op ··{last4} | Secret copied · ends in ··{last4} |
| `item.setup.noLongerSends` | Stuurt niet meer naar {connection} | No longer sends to {connection} |
| `item.setup.was` (web) | was: {value} | was: {value} |
| `item.setup.showAll` | Toon alle {n} wijzigingen | Show all {n} changes |
| `item.setup.undoTitle` | Goedkeuren · instellen | Approve · setup |
| `item.setup.undoBody` | Toepassen over 5 s · tik voor notitie | Applying in 5 s · tap to add a note |
| `item.setup.applying` | Toepassen… | Applying… |
| `item.setup.secretStep` | {i} van {n} | {i} of {n} |
| `item.setup.applied` | **Toegepast** op {date} om {time}. {connections} en {routes}. | **Applied** on {date} at {time}. {connections} and {routes}. |
| `item.setup.rejected` | **Afgewezen** op {date} om {time}. Er is niets veranderd. | **Rejected** on {date} at {time}. Nothing changed. |
| `item.setup.staleChip` | verouderd | outdated |
| `item.setup.staleRoute` | **Routes zijn veranderd na dit voorstel.** {route} is gewijzigd op {date} om {time}. Goedkeuren staat uit tot de agent opnieuw voorstelt. | **Routes changed after this proposal.** {route} changed on {date} at {time}. Approve stays off until the agent proposes again. |
| `item.setup.staleConnection` | **Een verbinding is veranderd na dit voorstel.** {connection} is ingetrokken of geeft een fout. Goedkeuren staat uit tot de agent opnieuw voorstelt. | **A connection changed after this proposal.** {connection} was revoked or has an error. Approve stays off until the agent proposes again. |
| `item.setup.staleName` | **Een naam is al in gebruik.** {name} bestaat al. Goedkeuren staat uit tot de agent opnieuw voorstelt. | **A name is already in use.** {name} already exists. Approve stays off until the agent proposes again. |
| `item.setup.refusedTitle` | Niet toegepast | Not applied |
| `item.setup.refusedBody` | Er is iets veranderd. Er is niets gewijzigd. | Something changed. Nothing was applied. |
| `item.setup.appOnly` (MCP) | Instellen keur je goed in de Helm-app. | You approve setup in the Helm app. |
| `item.setup.openInHelm` (MCP) | Open in Helm | Open in Helm |

The round's toast said "Routes zijn net veranderd."; the build uses the reason-neutral `refusedBody`, because the reason can also be a connection or a name.

## Bindings

- **Data:** [APP-1176-data-model.md](APP-1176-data-model.md). The card reads `setupProposals.forItem`: `change`, `before`, `state`, `applied`, connection names and `stale`. Mapping: `state: "open"` with `stale: null` → 1–4; `stale` set → 7; `applied` → 6; `rejected` → 9. Approve calls the public action `setupProposals.approve` after the 5 s undo; `{ applied: false, reason }` → 8. `{ applied: true, secrets }` → 5, one sheet per secret, then 6.
- **Web:** [src/features/item/ItemDetail.tsx](../../src/features/item/ItemDetail.tsx), the card after the summary. The secret modal reuses the W5b modal from [src/features/settings/ConnectionChooser.tsx](../../src/features/settings/ConnectionChooser.tsx); extract it into a shared component instead of copying it.
- **iOS:** [apps/mobile/src/features/items/detail/item-detail-screen.tsx](../../apps/mobile/src/features/items/detail/item-detail-screen.tsx). The secret sheet is a form sheet with the same `settings.connections.webhook` copy; copy with `expo-clipboard`.
- **Kinds:** `setup` in `ITEM_KINDS`, `DEFAULT_SECTION.setup = "choice"` and `APP_ONLY_KINDS` in [packages/core/src/model.ts](../../packages/core/src/model.ts); not in `RECENT_SIGN_IN_KINDS`. Icon: Lucide `sliders-horizontal`, SF Symbol `slider.horizontal.3`.
- **Tokens:** only existing Helm tokens (`surface`, `surface-2`, `line-2`, `text-2`, `ok`, `danger`, `accent-soft`, `accent-text`). No new tokens. `ok-soft` and `danger-soft` above mean the low-alpha tint of `ok` and `danger`, as the code already does (web `color-mix(in srgb, var(--danger) …)`, as in [PrepareInT3.tsx](../../src/features/item/PrepareInT3.tsx)).

## Rules the card relies on

- A proposal can only add callback connections (name and URL) and add, change or disable routes. Never OAuth connections, secrets, devices or settings; never delete or rename. `propose_setup` refuses the rest with `setupNotAllowed`.
- Applying is all or nothing. When anything in the snapshot changed, Helm applies nothing.
- The agent never receives a secret. It gets the answer with the new connection and route names and ids.
- A lost secret (response lost after commit) is recovered with "Maak een nieuw geheim" in Verbindingen.
