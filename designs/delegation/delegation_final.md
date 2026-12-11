# On your behalf: final design companion

Approved by Eric on 11 Dec 2026 (APP-1376): "Goedkeuren", choices 1A–5A as recommended, together with the data model in [APP-1376-data-model.md](APP-1376-data-model.md). Build from this file. Use [delegation_final.html](delegation_final.html) as the visual reference. The deciding round is [delegation_round1.html](delegation_round1.html), also at [claude.ai](https://claude.ai/artifact/RyH2N7uvBrc6NGNbycvYJJ), with screenshots in [round1/](round1/).

The user decides who may answer for them, and on which items: an agent (a delegate) or the recommendation after a wait (a default answer). Every answer given on their behalf carries a mark, can be reversed for 24 hours, and counts toward that rule's stats. Once a week Helm proposes, per rule, to widen or narrow it. Without a rule nothing changes: only the user answers.

This extends Instellingen, Nu, Beantwoord and the item detail in [helm_final.md](../helm_final.md), and reuses the change card and the "verouderd" pattern of [setup-proposal_final.md](../item/setup-proposal_final.md). Everything not named here stays as those companions say.

## Decisions

| Question | Decision | Rejected |
| --- | --- | --- |
| Where the rules live | **1A:** an own tab "Namens jou" in Instellingen, after Routes. Agents first, then "Advies na wachttijd". Each rule shows who, which items, this week's stats and a switch. | B: under Verbindingen › Agents. |
| Where answers on your behalf show | **2A:** a quiet dashed row at the top of Nu ("3 namens jou beantwoord") while anything can still be reversed. It does not count in "wachten op jou". Plus the filter "Namens jou" in Beantwoord. | B: only in Beantwoord. |
| Reversal window | **3A:** 24 hours for every rule (`REVERSE_WINDOW_MS`). After that the answer is final, like any answer. | B: per rule 1 h / 24 h / 7 d. |
| Weekly suggestion | **4A:** a concrete proposal (widen or narrow one step) as a change card, with the proposal, Houden and Uitzetten. | B: an open question. |
| When a default answer applies | **5A:** only when the poster sent `defaultAfter` **and** a rule of the user covers the item. The longer of the two waits counts. | B: the rule alone. |

Fixed, from the triage and the round:

- An agent never answers an item it asked itself (same MCP client). The Head of Engineering task needs its own connection.
- A rule with Mergen or Uitrollen is saved after Face ID (iOS) or a recent sign-in (web, last 5 minutes). High-tier merges need the separate switch "Ook merges met risico hoog". An item without a tier counts as high. The `headSha` check stays.
- A default rule can never name Mergen or Uitrollen. An item without `recommended` never gets a default answer.
- Only the user, in the Helm app, creates, changes or deletes a rule. An agent never can.
- Existing data stays untouched: no backfill.

## Screens

### Instellingen › Namens jou (V1–V4, W1–W2)

- **V1:** a new row "Namens jou" in Instellingen after Routes, icon Lucide `user-round-check` / SF Symbol `person.crop.circle.badge.checkmark`, value "{n} aan". Web: a tab "Namens jou" between Routes and Secties.
- **V2:** title, intro "Wie mag voor jou antwoorden, en op welke items. Zonder regel antwoord alleen jij." Group "Agents" with a count, then "Advies na wachttijd" with a count, each with its footnote. Then "Regel toevoegen".
- **Rule card:** name (semibold), the answerer line with icon (`user-round-check` for an agent, `timer` for a default), chips for sections, tier ("tot middel", "alleen laag") and apps ("alle apps" or the names), and a stats line "Deze week **14** beantwoord · **1** teruggedraaid". A switch on the right. An off rule is dimmed, keeps its stats and reads "Uit sinds 6 dec · 9 beantwoord · 3 teruggedraaid".
- **W1 (web):** the same as a table: Regel (with "sinds {date} · {n} beantwoord · {r} terug"), Wie, Items, Deze week, Aan. A click opens the rule in the side panel.
- **V3 / W2, new or changed rule:** a form sheet (iOS) or side panel (web). In order: Wie antwoordt (segmented "Een agent" | "Advies na wachttijd"), Agent (picker of agents that posted through MCP) or Wachttijd, Secties (checklist, at least one), Tot risico (Laag | Middel | Hoog, footnote "Een item zonder risico telt als hoog."), Apps (default "Alle"), Vragen van (default "Elke agent"), Mergen ("Ook merges met risico hoog", only when Mergen is ticked, agent rules only), Naam. "Bewaar" is enabled with an answerer and at least one section. A default rule hides Mergen and Uitrollen from the checklist.
- **V3a:** saving a rule with Mergen or Uitrollen runs Face ID (iOS) or the recent sign-in confirm (web: "Bevestig dat jij het bent. Deze regel bevat Mergen. Daarna wordt hij meteen bewaard." with Annuleer / Doorgaan). Cancel saves nothing.
- **V3b:** a failed save keeps the sheet open with the input and shows the error inline.
- **V4, rule detail:** name and answerer line with "sinds {date}"; three stats (deze week, teruggedraaid, % terug); "Laatste 4 weken" bars (answered in `surface-3`, reversed in `danger`) with a legend and totals; "Laatste antwoorden" (a reversed one struck through with the chip "teruggedraaid" and "jij: {answer}"); "Regel wijzigen" and "Regel verwijderen" with the footnote "Verwijderen houdt de antwoorden; ze tonen dan "regel verwijderd"." Delete asks for confirmation first.

### Nu, Beantwoord and the answered item (N1–N7, W3–W5)

- **N1 / W5, the quiet row:** at the top of Nu, above the first section. Dashed `line-2` border, neutral `surface`, icon `user-round-check`, "{n} namens jou beantwoord", subline "Laatste: {section} {ref} door {agent}, {time}", chevron (web: "Bekijk"). Not counted in "{n} wachten op jou". It disappears when nothing can be reversed any more. An open item with a running default shows a chip "auto {time left}" with a `timer` icon in its row.
- **N2:** the list "Namens jou", opened from the row; the same list is the filter "Namens jou" in Beantwoord (web segmented: "Alles {n}", "Namens jou {n}", "Niet aangekomen {n}"). Each row has the mark ("namens jou · {agent}" or "advies na {n}u") and on the right "nog {time}" left to reverse. Under it: "Na 24 uur staan ze alleen nog in Beantwoord, met het teken." and a group "Teruggedraaid".
- **N3 / W3, the answered item:** a chip "namens jou" in the header chips. The block "namens jou" takes the place of "Jouw antwoord": "{agent} koos **{answer}** namens jou", "{date} {time} · regel {rule} · commit {sha}" (commit for a merge), "Reden: {reason}", then "Kan tot {date} {time}" and the button "Terugdraaien" (`undo` icon; web shortcut `R`). Then "Wat Helm ermee deed", as today.
- **N4 / W4, reversing:** a sheet (iOS) or modal (web): "Terugdraaien", "Kies je eigen antwoord. {agent} krijgt het als nieuw antwoord, met je notitie." The agent's choice is listed, checked and disabled ("gekozen door {agent}"). Then the other options with "Kies", and "Later beslissen" ("Het item komt terug in Nu."). A note field "Notitie voor de agent (mag leeg)". Web shortcuts `1`, `2`…
- **N4a:** after an ack with outcome `done`, a warning callout on top: "De agent heeft al gehandeld: {ack} om {time}. Terugdraaien maakt dat niet ongedaan; de agent krijgt je antwoord om op te handelen." Reversing is still allowed.
- **N5:** the usual 5 s undo toast "Teruggedraaid · {answer}", "Gaat over 5 s naar {agent}", "Ongedaan". After it, the old answer is struck through with the chip "teruggedraaid", and "Jouw antwoord" shows below it. The new answer goes out by callback and route like any answer.
- **N6:** after 24 hours, no button: "Terugdraaien kon tot {date} {time}."
- **N7:** offline: the usual banner, "Terugdraaien" disabled.

### Default answers (D1–D3, W6)

- **D1 / W6:** a neutral callout above "Waarom jij": "Helm kiest "{answer}" om {time} als jij niet eerder antwoordt (over {left}). Regel: {rule}." The recommended option shows "Advies · automatisch om {time}" on web. The user's answer always wins.
- **D2:** the poster asked `defaultAfter` but no rule covers it: no callout, a footnote under the answer: "De agent vroeg om een standaardantwoord na {wait}. Geen regel van jou staat dat toe, dus Helm wacht op jou." with the link "Regel maken".
- **D3:** answered by default: the same block as N3 with the `timer` icon, "Helm koos het advies **{answer}** namens jou", "{date} {time}, na {wait} zonder antwoord · regel {rule}", no reason, and "Terugdraaien".

### Weekly suggestion (K1–K4, W7)

- Kind `ruleReview`, section Keuzes, origin Helm, chip "regel". Answerable only in the Helm app (like setup). The row opens the item; no one-tap button.
- **K1 (widen) / K2 (narrow):** title "Weekvoorstel: {rule}", question "Deze regel houden, verruimen of inperken?", three stats ("{n} beantwoord", "{r} teruggedraaid", and "4 weken zonder" or "{p} % terug"), then a change card "Voorstel: verruimen" or "Voorstel: inperken" with "1 gewijzigd" in the setup card's style: the changed field with the old value struck through and the new one with `plus`, and one line of reason ("Merges met risico hoog blijven uit; daar is de aparte schakelaar voor." or "De 3 teruggedraaide antwoorden waren alle 3 voor Foundry."). Options: the proposal (amber, "Verruim: tot risico hoog" / "Inperk: alleen Gather"), "Houden" ("Er verandert niets."), "Uitzetten" ("De regel gaat uit."). Web shortcuts `1`–`3`. Footnote "Van Helm · elke maandag, per regel met antwoorden. Alleen in de Helm-app te beantwoorden."
- **K3, stale:** the rule changed after the proposal: chip "verouderd", accent callout "Je hebt de regel gewijzigd na dit voorstel ({date} {time}). Het voorstel staat uit; Houden en Uitzetten kunnen nog." The proposal option is disabled.
- **K4, applied:** in Beantwoord, ok callout "Verruimd op {date} om {time}. De regel geldt nu tot risico hoog." with "Regel bekijken".

### Other chat apps (M1)

`show_item` on an answer given on your behalf shows the mark "namens jou", "{agent} koos {answer} om {time} · regel {rule}", a lock callout "Terugdraaien doe je in de Helm-app, tot {date} {time}." and "Open in Helm". Reversing there is impossible. A `ruleReview` item shows the lock callout of the setup card.

## States

| # | Screen | State |
| --- | --- | --- |
| V2 | Rules | Loaded: agents and default rules, an off rule dimmed. |
| V2a | Rules | Empty: icon, "Nog geen regels", "Zonder regel antwoord alleen jij. Een regel laat een agent, of het advies na een wachttijd, antwoorden op items die jij kiest.", "Regel maken". |
| V2b | Rules | Loading: skeleton in the shape of a rule card. |
| V2c | Rules | English: UI strings in English; rule names stay as typed. |
| V2d | Rules | Dynamic Type XL: chips wrap, the switch stays right. |
| V3a/b | Editor | Face ID / recent sign-in; save failed. |
| N1–N7 | Answers | As above: quiet row, list, answered item, reverse, after ack, reversed, window passed, offline. |
| D1–D3 | Default | Running, asked but not allowed, given. |
| K1–K4 | Weekly | Widen, narrow, stale, applied. |

## Copy

Every string goes in [packages/core/src/messages](../../packages/core/src/messages): a new `delegation.ts`, plus `item.ts` for the item blocks. Suggested keys:

| Key | NL | EN |
| --- | --- | --- |
| `delegation.title` | Namens jou | On your behalf |
| `delegation.intro` | Wie mag voor jou antwoorden, en op welke items. Zonder regel antwoord alleen jij. | Who may answer for you, and which items. Without a rule, only you answer. |
| `delegation.agents` | Agents | Agents |
| `delegation.defaults` | Advies na wachttijd | Recommendation after a wait |
| `delegation.add` | Regel toevoegen | Add rule |
| `delegation.agentsFoot` | Een agent beantwoordt nooit een vraag die hij zelf stelde. | An agent never answers a question it asked itself. |
| `delegation.defaultsFoot` | Alleen voor items waar de agent om een standaardantwoord vroeg, en die een advies hebben. | Only for items whose agent asked for a default answer, and that have a recommendation. |
| `delegation.enabledCount` | {n} aan | {n} on |
| `delegation.agentAnswers` | {agent} antwoordt | {agent} answers |
| `delegation.defaultAnswers` | Het advies na {wait} | The recommendation after {wait} |
| `delegation.upToTier` | tot {tier} | up to {tier} |
| `delegation.lowOnly` | alleen laag | low only |
| `delegation.allApps` | alle apps | all apps |
| `delegation.weekStats` | Deze week {n} beantwoord · {r} teruggedraaid | This week {n} answered · {r} reversed |
| `delegation.offSince` | Uit sinds {date} | Off since {date} |
| `delegation.since` | sinds {date} | since {date} |
| `delegation.emptyTitle` | Nog geen regels | No rules yet |
| `delegation.emptyBody` | Zonder regel antwoord alleen jij. Een regel laat een agent, of het advies na een wachttijd, antwoorden op items die jij kiest. | Without a rule, only you answer. A rule lets an agent, or the recommendation after a wait, answer items you choose. |
| `delegation.emptyAction` | Regel maken | Create rule |
| `delegation.editor.newTitle` | Nieuwe regel | New rule |
| `delegation.editor.who` | Wie antwoordt | Who answers |
| `delegation.editor.anAgent` | Een agent | An agent |
| `delegation.editor.agentFoot` | Alleen agents met een eigen MCP-koppeling. Een agent beantwoordt nooit een vraag die hij zelf stelde. | Only agents with their own MCP connection. An agent never answers a question it asked itself. |
| `delegation.editor.wait` | Wachttijd | Wait |
| `delegation.editor.sections` | Secties | Sections |
| `delegation.editor.sectionsCount` | {n} gekozen | {n} chosen |
| `delegation.editor.tier` | Tot risico | Up to risk |
| `delegation.editor.noTier` | Een item zonder risico telt als hoog. | An item without a risk counts as high. |
| `delegation.editor.apps` | Apps | Apps |
| `delegation.editor.askers` | Vragen van | Questions from |
| `delegation.editor.anyAgent` | Elke agent | Any agent |
| `delegation.editor.all` | Alle | All |
| `delegation.editor.highMerge` | Ook merges met risico hoog | Also high-risk merges |
| `delegation.editor.lockFoot` | Een regel met Mergen of Uitrollen bewaar je met Face ID. | You save a rule with Merge or Release with Face ID. |
| `delegation.editor.lockFootWeb` | Een regel met Mergen of Uitrollen bewaar je na opnieuw inloggen (laatste 5 minuten). | You save a rule with Merge or Release after signing in again (last 5 minutes). |
| `delegation.editor.confirm` | Bevestig dat jij het bent. Deze regel bevat Mergen. Daarna wordt hij meteen bewaard. | Confirm it is you. This rule includes Merge. It is saved right after. |
| `delegation.editor.name` | Naam | Name |
| `delegation.editor.save` | Bewaar | Save |
| `delegation.detail.thisWeek` | deze week | this week |
| `delegation.detail.reversed` | teruggedraaid | reversed |
| `delegation.detail.reversedShare` | terug | reversed |
| `delegation.detail.lastWeeks` | Laatste 4 weken | Last 4 weeks |
| `delegation.detail.lastAnswers` | Laatste antwoorden | Recent answers |
| `delegation.detail.edit` | Regel wijzigen | Edit rule |
| `delegation.detail.delete` | Regel verwijderen | Delete rule |
| `delegation.detail.deleteFoot` | Verwijderen houdt de antwoorden; ze tonen dan "regel verwijderd". | Deleting keeps the answers; they then show "rule deleted". |
| `delegation.ruleDeleted` | regel verwijderd | rule deleted |
| `inbox.behalf.row` | {n} namens jou beantwoord | {n} answered on your behalf |
| `inbox.behalf.last` | Laatste: {section} {ref} door {agent}, {time} | Latest: {section} {ref} by {agent}, {time} |
| `inbox.behalf.filter` | Namens jou | On your behalf |
| `inbox.behalf.listIntro` | Beantwoord door een agent of door het advies. Tik om terug te draaien; dat kan tot 24 uur na het antwoord. | Answered by an agent or by the recommendation. Tap to reverse; you can until 24 hours after the answer. |
| `inbox.behalf.listFoot` | Na 24 uur staan ze alleen nog in Beantwoord, met het teken. | After 24 hours they are only in Answered, with the mark. |
| `inbox.behalf.timeLeft` | nog {time} | {time} left |
| `inbox.behalf.auto` | auto {time} | auto {time} |
| `item.behalf.mark` | namens jou | on your behalf |
| `item.behalf.markAgent` | namens jou · {agent} | on your behalf · {agent} |
| `item.behalf.markDefault` | advies na {wait} | recommendation after {wait} |
| `item.behalf.byAgent` | {agent} koos **{answer}** namens jou | {agent} chose **{answer}** on your behalf |
| `item.behalf.byDefault` | Helm koos het advies **{answer}** namens jou | Helm chose the recommendation **{answer}** on your behalf |
| `item.behalf.meta` | {when} · regel {rule} | {when} · rule {rule} |
| `item.behalf.afterWait` | na {wait} zonder antwoord | after {wait} without an answer |
| `item.behalf.reason` | Reden: {reason} | Reason: {reason} |
| `item.behalf.until` | Kan tot {when} | Possible until {when} |
| `item.behalf.passed` | Terugdraaien kon tot {when}. | Reversing was possible until {when}. |
| `item.behalf.reverse` | Terugdraaien | Reverse |
| `item.behalf.reversedChip` | teruggedraaid | reversed |
| `item.behalf.reverseIntro` | Kies je eigen antwoord. {agent} krijgt het als nieuw antwoord, met je notitie. | Choose your own answer. {agent} gets it as a new answer, with your note. |
| `item.behalf.chosenBy` | gekozen door {agent} | chosen by {agent} |
| `item.behalf.later` | Later beslissen | Decide later |
| `item.behalf.laterHint` | Het item komt terug in Nu. | The item returns to Now. |
| `item.behalf.note` | Notitie voor de agent (mag leeg) | Note for the agent (optional) |
| `item.behalf.acted` | De agent heeft al gehandeld: {ack} om {time}. Terugdraaien maakt dat niet ongedaan; de agent krijgt je antwoord om op te handelen. | The agent already acted: {ack} at {time}. Reversing does not undo that; the agent gets your answer to act on. |
| `item.behalf.undoTitle` | Teruggedraaid · {answer} | Reversed · {answer} |
| `item.behalf.undoBody` | Gaat over 5 s naar {agent} | Goes to {agent} in 5 s |
| `item.behalf.appOnly` (MCP) | Terugdraaien doe je in de Helm-app, tot {when}. | You reverse in the Helm app, until {when}. |
| `item.default.running` | Helm kiest "{answer}" om {time} als jij niet eerder antwoordt (over {left}). Regel: {rule}. | Helm picks "{answer}" at {time} unless you answer first (in {left}). Rule: {rule}. |
| `item.default.auto` (web) | Advies · automatisch om {time} | Recommendation · automatic at {time} |
| `item.default.ignored` | De agent vroeg om een standaardantwoord na {wait}. Geen regel van jou staat dat toe, dus Helm wacht op jou. | The agent asked for a default answer after {wait}. No rule of yours allows it, so Helm waits for you. |
| `item.default.createRule` | Regel maken | Create rule |
| `item.ruleReview.kindChip` | regel | rule |
| `item.ruleReview.title` | Weekvoorstel: {rule} | Weekly suggestion: {rule} |
| `item.ruleReview.question` | Deze regel houden, verruimen of inperken? | Keep, widen or narrow this rule? |
| `item.ruleReview.answered` | {n} beantwoord | {n} answered |
| `item.ruleReview.reversed` | {n} teruggedraaid | {n} reversed |
| `item.ruleReview.quietWeeks` | {n} weken zonder | {n} weeks without |
| `item.ruleReview.reversedShare` | {p} % terug | {p} % reversed |
| `item.ruleReview.widen` | Voorstel: verruimen | Suggestion: widen |
| `item.ruleReview.narrow` | Voorstel: inperken | Suggestion: narrow |
| `item.ruleReview.applyWiden` | Verruim: {change} | Widen: {change} |
| `item.ruleReview.applyNarrow` | Inperk: {change} | Narrow: {change} |
| `item.ruleReview.keep` | Houden | Keep |
| `item.ruleReview.keepHint` | Er verandert niets. | Nothing changes. |
| `item.ruleReview.disable` | Uitzetten | Turn off |
| `item.ruleReview.disableHint` | De regel gaat uit. | The rule turns off. |
| `item.ruleReview.highMergeStays` | Merges met risico hoog blijven uit; daar is de aparte schakelaar voor. | High-risk merges stay off; the separate switch is for that. |
| `item.ruleReview.footer` | Van Helm · elke maandag, per regel met antwoorden. Alleen in de Helm-app te beantwoorden. | From Helm · every Monday, per rule with answers. Answer only in the Helm app. |
| `item.ruleReview.stale` | Je hebt de regel gewijzigd na dit voorstel ({when}). Het voorstel staat uit; Houden en Uitzetten kunnen nog. | You changed the rule after this suggestion ({when}). The suggestion is off; Keep and Turn off still work. |
| `item.ruleReview.applied` | Verruimd op {date} om {time}. {summary} | Widened on {date} at {time}. {summary} |
| `item.ruleReview.appliedNarrow` | Ingeperkt op {date} om {time}. {summary} | Narrowed on {date} at {time}. {summary} |
| `item.ruleReview.viewRule` | Regel bekijken | View rule |

The narrow reason line ("De 3 teruggedraaide antwoorden waren alle 3 voor Foundry.") is built from the proposal: `item.ruleReview.narrowReasonApp` / `narrowReasonSection` with `{n}` and `{name}`.

## Bindings

- **Data:** [APP-1376-data-model.md](APP-1376-data-model.md). Rules: `delegation.list`, `save`, `setEnabled`, `remove`. Reversal: `answers.reverse` after the 5 s undo. Weekly: `ruleReviews.decide`. Delegates answer with the MCP tool `answer_for_user`.
- **Web:** settings tab next to [src/features/settings/Routes.tsx](../../src/features/settings/Routes.tsx) (register it in `Settings.tsx` and `settings-path.ts`); the quiet row in [src/features/inbox/InboxList.tsx](../../src/features/inbox/InboxList.tsx); the filter in [src/features/answered/Answered.tsx](../../src/features/answered/Answered.tsx); the blocks, callouts and the weekly card in [src/features/item/ItemDetail.tsx](../../src/features/item/ItemDetail.tsx), reusing the setup change card.
- **iOS:** a `delegation` folder under [apps/mobile/src/features/settings](../../apps/mobile/src/features/settings) next to `routes`, its row in `overview/settings-overview-screen.tsx`; the quiet row in `features/now/inbox`; the filter in `features/answered/list`; the blocks in [item-detail-screen.tsx](../../apps/mobile/src/features/items/detail/item-detail-screen.tsx), the weekly card reusing `setup-card.tsx`. The reverse sheet is a form sheet. Face ID through the existing merge confirmation.
- **Kinds:** `ruleReview` in `ITEM_KINDS`, `DEFAULT_SECTION.ruleReview = "choice"`, `APP_ONLY_KINDS`, not `RECENT_SIGN_IN_KINDS` (a widening that adds Mergen asks the confirmation in `decide`). Icon: Lucide `user-round-check`, SF Symbol `person.crop.circle.badge.checkmark`; default answers use Lucide `timer` / SF Symbol `timer`.
- **Tokens:** only existing Helm tokens (`surface`, `surface-2`, `surface-3`, `line-2`, `text-2`, `text-3`, `accent-soft`, `accent-text`, `ok`, `danger`). No new tokens. The mark is icon plus word, never colour alone.
- **Accessibility:** VoiceOver and screen readers read the mark as one sentence: "Namens jou beantwoord door Claude HoE, Mergen, terugdraaien kan tot morgen 10:42."

## Build order

Three PRs, each blocked by the one before:

1. Schema, model constants, the rules screen (V1–V4, W1–W2) and the delegate path (`answer_for_user`, the mark N3, M1).
2. Reversal and default answers: `answers.reverse` (N1–N7, W3–W5), `defaultAfter` on `post_item` / `update_item` and the scheduled default (D1–D3, W6).
3. Stats per rule (V4 bars) and the weekly suggestion (cron, `ruleReviews`, K1–K4, W7).
