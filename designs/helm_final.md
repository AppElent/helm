# Helm: final design companion

[OpenBot] Designer, 30 Nov 2026. Approved by Eric on 30 Nov 2026 ("Goedgekeurd", all eight choices as recommended). Build from this file; the canvas is the visual reference.

| | Link |
| --- | --- |
| Final canvas | https://claude.ai/artifact/YJjECvo1ShXGwY42AshXu3 · source `helm_final.html` |
| Round 1 (deciding round, 8 choices) | https://claude.ai/artifact/Smb4CJvsCL9bzLJVTqLujW |
| Round 2 (iPhone Triaged, Beantwoord, Verbindingen, Routes, Face ID) | https://claude.ai/artifact/E5HSqpDCX8C36FHZQkvkMS |
| Issues | APP-1046 (design), APP-1045 (umbrella), APP-1049 (web), iOS sub-issue |
| Data model | Linear document "Helm: generic model and data model" on APP-1045, including section v2.1 (generic providers, two languages) |

Board IDs below (W1, P2, S5, …) match the labels on the final canvas.

## Decisions

1. Theme follows the system: light and dark on web and iOS.
2. One-tap answers in lists for items with a recommendation, except in Design & datamodel and Uitrollen, where the row opens the item. Merge and release answers require a recent confirmation (see "Recent confirmation").
3. A 5-second undo window before an answer is sent; a note can be added in that window.
4. The Live Activity shows and opens only; it has no answer buttons.
5. Sections are grouped Beslissen · Doen · Bekijken.
6. Light filters: search and App in action sections; the full filter set only in Triaged.
7. Similar items stack in Nu per section and app; each item is still answered on its own. No bulk "follow advice".
8. Routes: one route per section in v1.
9. Generic and bilingual (Eric, 30 Nov: "nederlands en engels. Kijk wat je kunt generaliseren."):
   - Connections are typed by kind (Issues, Code, Errors, Callbacks), and the provider is a choice within the kind.
   - Item links are shown by kind, never by brand.
   - The UI ships in Dutch and English (boards G1–G4).
10. MCP views (Eric, 30 Nov: "binnen scope valt ook interactieve mcp elementen"): `show_item`, `show_inbox` and `show_connections` show Helm inside other chat apps, like the Gather and Foundry views (boards M1–M6).

## Information architecture

| Area | Web | iOS |
| --- | --- | --- |
| Nu (home) | Sidebar item, default route `/` | Tab 1 "Nu", badge = open count |
| Sections | Sidebar groups | Tab 2 "Secties" (grouped inset list, P5) |
| Beantwoord | Sidebar, bottom | Tab 3 "Beantwoord" (B1) |
| Instellingen | Sidebar, bottom; tabs Meldingen · Verbindingen · Routes · Secties · Account | Gear top-right on Nu; pushed list (P6), with Verbindingen (V1) and Routes (V2, V3) |

Section order and grouping (fixed list; the user can hide sections in Instellingen › Secties):

- **Beslissen:** Design & datamodel, Mergen, Uitrollen, Keuzes, Feedback
- **Doen:** Testen, Met de hand
- **Bekijken:** Nieuw, Triaged

Web layout: three columns at 1280 and wider (sidebar 228 · list 492 · detail). Between 1024 and 1279 there are two columns, and the detail replaces the list with a back link. Below 1024 there is one column and the sidebar becomes a menu. Nested pages carry a breadcrumb (web standard). An item has its own URL, `/i/<itemId>`.

## Nu (W1, P1, F1)

- **Content:** every open item for the signed-in user, plus Nieuw items (failed auto-triage) and Triaged items marked Twijfel. The rest of Triaged is not shown.
- **Header:** "Nu", then "**{n} wachten op jou** · oudste {age}". When any item has `blocksWork`, iOS adds " · {k} blokkeren werk" in accent.
- **Sort:** oldest wait first, by `createdAt` of the item, or the source `createdAt` for pulled items.
- **Groups by wait:** "Langer dan een week" (over 7 days), "Deze week" (2 to 7 days), "Laatste 48 uur". Empty groups are hidden. Each group header shows its count on the right.
- **Stacking:** two or more open items with the same section and app in the same group collapse into one stack row: "{n} {sectie-meervoud} in {app}", with the subline "{samenvatting}, advies: {label} · {min}–{max}u". Without a recommendation the subline leaves "advies" out, and an equal range shows once ("4u"). The stack is collapsed by default, and expanding it shows each child row with its own buttons. Use the plural label "merges" for Mergen; other sections use "{n} items in {sectie} · {app}".
- **iOS filter chips:** Alles {n} · Blokkeert {k} (only when k > 0) · then each section with count > 0, ordered by count.
- **Web toolbar:** search ("Zoek op ID of titel", shortcut `/`) and an App menu.

### Row anatomy

1. **Tile:** the section icon (28 px web, 30 px iOS). The tile is accent-tinted when `blocksWork`.
2. **Title:** the item title, one line, with an ellipsis. A leading copy of the item's own ID ("APP-1096: …") is left out; the ID stays in the meta line.
3. **Question line:** `question`, or `summary` when there is no question, one line.
4. **Meta line:** one line on iOS. When it does not fit, the app name truncates and the estimate drops first; the chip, ID and wait keep their width.
   - The "blokkeert werk" chip, when `blocksWork`.
   - An app dot and the app name.
   - The ID, in mono.
   - The wait time: `{h}u` under 48 h, otherwise `{d}d`. Red when over 7 days.
   - `~{estimateMinutes} min`, for Met de hand and Testen only.
5. **Action:** one of these, depending on the section:
   - The recommended option as a filled button. A second option may appear as an outlined button when it is short: "Niet nu", "Probleem", "Pas aan". These one-tap buttons sit below the text, on their own line, right-aligned (web and iOS, Eric, 2 Dec 2026), so the title and question line keep the full text width.
   - "Bekijk" (web) or a chevron (iOS), for sections without one-tap (Design & datamodel, Uitrollen), for Met de hand, and for items without a recommendation.

Row tap opens the item (detail pane on web, push on iOS).

**iOS swipe:**

- Leading swipe reveals the recommended action. A full swipe reveals it but does not send it.
- Trailing swipe reveals "Later" and "Open".
- A long press shows a context menu with all options, plus "Open issue" and "Kopieer ID".

Every swipe action is also a visible button or in the item.

**Web keyboard:**

| Key | Action |
| --- | --- |
| `J` / `K` | Next / previous row |
| `Enter` | Open the item |
| `1`–`4` | Choose an option in the open item |
| `N` | Focus the note |
| `/` | Search |
| `Esc` | Close the detail on narrow layouts |

## Item detail (W1 right, W2 right, P2, P3)

Order, top to bottom:

1. **Breadcrumb or back:** web shows "{Sectie} › {ID}" with `K`/`J` hints. iOS shows back to the list, plus "{i} van {n}" when opened from a stack.
2. **Title**, then chips: app, the PR number, "checks groen" when known, "datamodel" or a risk tier when present, "blokkeert werk", and "wacht {age}".
3. **Question** (`question`), 17 px web, 19 px iOS, semibold. A commit SHA renders in mono.
4. **"Waarom jij"** block (`why`). It is required for every posted item; when it is missing, show "Geen reden meegegeven" in text-3 so the agent's gap is visible.
5. **Callout "Bestaande data:"** for kind `datamodel`. It comes from `details` or a dedicated line in `summary`. It is shown even when nothing changes ("verandert niet").
6. **Summary** (`summary`), text-2.
7. **Steps** for kind `hands`, from `details`. These are numbered steps, and backtick code becomes a copy row.
7b. **Head moved (G2):** when the `pr` ref's current head differs from the item's `headSha`:
   - A chip "head verschoven" / "head moved", in danger.
   - An accent callout: "**De PR is veranderd na deze vraag** (nu {sha}). Mergen staat uit tot de agent opnieuw vraagt." In English: "**The PR changed after this question** (now {sha}). Merge is off until the agent asks again."
   - The merge option is disabled (45 % opacity); "Niet nu" / "Not now" stays available.
   - In lists, the row's one-tap merge button is replaced by "Bekijk" / "View".
8. **Answer:**
   - The label "Antwoord".
   - The note field, with placeholder "Notitie voor de agent (mag leeg)" on web and "Notitie (mag leeg)" on iOS.
   - Then one option card per option: label, consequence, and the "Advies" chip on the recommended one. The card is accent-tinted and its button filled.
   - Tapping an option's button sends that answer with the note. That is one tap; there is no separate "Versturen".
9. **Links:** a "Links" list built from `items.refs`, one row per ref, in this order: issue, pr, thread, design, error, then other `links` such as Preview.
   - Each row shows an icon per ref kind, a label, and a subline: "{provider} · {extra}".

     | Ref kind | Label (NL / EN) | Subline extra |
     | --- | --- | --- |
     | `issue` | "Issue {externalId}" | the issue state |
     | `pr` | "Pull request #{n}" | repo and head |
     | `thread` | "Thread" | — |
     | `design` | "Design" or "Datamodel" | — |
     | `error` | "Fout {id}" / "Error {id}" | — |

   - The `pr` row carries a status chip from the Code connection:

     | Status | NL | EN | Colour |
     | --- | --- | --- | --- |
     | CI passing | "CI groen" | "CI passing" | ok |
     | CI failing | "CI faalt" | "CI failing" | danger |
     | CI running | "CI loopt" | "CI running" | neutral |
     | Not mergeable | "niet mergebaar" | "not mergeable" | danger |

   - The same status repeats as a chip under the title.
   - On web, a compact link row is allowed in the wide layout (W1); G1 shows the list form, which is the default.
10. **"Details"** disclosure (`details` markdown), collapsed by default.
11. **Footer:** "Gepost door {agent client name} via MCP · {date time} · route {sectie}: {route actions}". In English: "Posted by {agent} via MCP · {date time} · route {section}: {actions}". For pulled items, "Uit {provider}" / "From {provider}" replaces the agent.

Hands-on items (P3) put their options in a 2×2 grid at the bottom, for example "Gedaan" (filled), "Laat T3 het doen", "Probleem", "Later".

Option labels and consequences are item text: the agent writes them in the user's locale (`get_profile`). Helm never translates item text.

## Answering flow

1. A tap on an option, or the advice button in a row, starts the flow.
2. When the section is Mergen or Uitrollen, and the last confirmation is older than 5 minutes, run the recent confirmation first (S7, F2).
3. **Pending:** the button shows a spinner and "Versturen…", and the other options are disabled (S4). In a list, the row stays in place, dimmed.
4. **Undo toast:** "{Optie} · {ID}", with "+ notitie" on web and "Tik voor notitie" on iOS, and a countdown ring. It offers "Ongedaan maken" on web and "Ongedaan" on iOS, and lasts 5 seconds. Undo restores the item exactly, note included.
5. After 5 seconds the answer is written to `answers` and the deliveries start. The item leaves Nu and appears in Beantwoord as "Bezig".
6. **Failure to save** (network): the item returns to its place, and the toast reads "Niet verstuurd. Probeer opnieuw." with the action "Opnieuw". The note text is kept.

Several answers in a row each get their own toast. Show only the newest; earlier ones are committed when it replaces them.

## Recent confirmation (S7, F2)

- **iOS:** Face ID through a Secure Enclave device key that the server verifies. The system prompt reads "Bevestig "{Optie}" voor {ID}." The fallback is the device passcode. On cancel, nothing is sent and the item is unchanged.
- **Web:** an inline callout in the item: "**Bevestig dat jij het bent.** Voor mergen en uitrollen moet je de laatste 5 minuten zijn ingelogd. Daarna gaat je antwoord meteen door." The buttons are "Doorgaan" (Clerk re-verification) and "Annuleer". After success, the pending answer continues without a second tap.

## Sections

| Section | Source | Options (labels) | In Nu | One-tap in list |
| --- | --- | --- | --- | --- |
| Nieuw | issues connection, live (failed auto-triage) | edit fields, "Klopt" | yes | "Klopt" |
| Triaged | issues connection, live, last 21 days; Twijfel segment | edit fields, "Klopt", "Ga door" | Twijfel only | "Klopt" |
| Design & datamodel | items | "Akkoord" / "Bouwen", "Niet nu" (+ note) | yes | no |
| Mergen | items (pinned `headSha`) | "Mergen", "Niet nu" | yes, stacked | "Mergen" |
| Testen | items | "Werkt", "Probleem", "Later" | yes | "Werkt" |
| Uitrollen | items | "Uitrollen", "Later", "Niet doen" | yes | no |
| Met de hand | items | "Gedaan", "Laat T3 het doen", "Probleem", "Later" | yes | no |
| Keuzes | items | the item's options | yes | the recommendation |
| Feedback | items (Sentry feedback) | "Doen", "Niet doen", "Later" | yes | the recommendation |

Section subtitles (web list header):

- **Design & datamodel:** "Ontwerpen en schemawijzigingen die jouw akkoord nodig hebben."
- **Mergen:** "PR's die op jouw ja wachten. Helm stuurt je antwoord met de commit die je zag."
- **Testen:** "Alleen als het echt met de hand getest moet worden."
- **Uitrollen:** "Naar productie of de App Store."
- **Met de hand:** "Wat niet via MCP kan."
- **Keuzes:** "Losse keuzes, met advies."
- **Feedback:** "Feedback van gebruikers uit Sentry."
- **Nieuw:** "Issues waar de automatische triage niet uitkwam."
- **Triaged:** "De triage deed dit zelf. Kijk alleen waar de agent twijfelt."

A section page also lists live issues (from the issues connection) that match the section but have no item yet. They go under "Ook in {provider}, nog zonder vraag" ("Also in {provider}, no question yet"), which keeps Regie's coverage. The page ends with a link "{n} eerder beantwoord in deze sectie" to Beantwoord, filtered.

### Triaged (W3, T1, T2)

- **Segment:** "Twijfel {n}" (default) or "Alles {n}".
- **Web table columns:** Issue (ID mono, title, a reason line), Twijfel (reason chip), App, Prio, Risico, Soort, and an action.
- **Editing:** each value is a menu that writes to the issue at once, through the provider adapter, optimistic, with a revert and toast on error. The action is "Klopt" (confirms the triage), "Ga door" (for ready-for-human), or "Kies app" or "Kies soort" when a value is missing.
- **iOS:** a list with "Klopt", "Kies app" or "Ga door" on the row. Prio, Risico, Soort, App, "Ga door zonder mij" and "Open issue" are in the long-press menu (T2).
- **Twijfel reasons** shown as the chip: "risico ≠ prio", "geen app", "geen soort", "wacht op jou", "ontwerp nodig". They come from the item's uncertainty note or the derived checks.

### Beantwoord (S6, B1, B2)

- Grouped by day ("Vandaag", "Gisteren", then the date).
- Each row has the title, "{keuze} · {tijd} · {ID}", and a state chip: "Verwerkt" (all deliveries done), "Bezig" (pending), or "Niet aangekomen" (any delivery failed after its retries).
- **Detail (B2):**
  - "Jouw antwoord" (choice, time, note).
  - "Wat Helm ermee deed · route {sectie}": one row per delivery with its state, time and result or `lastError`, plus "Opgehaald via MCP" when an agent listed the answer.
  - **Failed:** primary "Item heropenen" (returns the question, with a new `headSha` if there is one), secondary "Opnieuw versturen".
- **A failed delivery also shows as a banner at the top of Nu (S5):** "**Je antwoord op {ID} kwam niet aan.** {lastError in plain words}. Het item staat weer open." The actions are "Bekijk item" and "Verberg".
  - "Verberg" only hides the banner on this device. The answer stays "Niet aangekomen" in Beantwoord until "Opnieuw versturen" delivers it or "Item heropenen" replaces it.

## Instellingen

### Meldingen (W4, P6)

- **Per-section toggles:** all off by default. The group header is "Meldingen per sectie", with "Standaard uit". The rows are Design & datamodel, Mergen, Uitrollen, Keuzes, Feedback, Testen, Met de hand, "Nieuw (uitval van de triage)", "Twijfel in Triaged". An enabled row shows "aan sinds {date}".
- **Live Activity:** one toggle, "Op vergrendelscherm en Dynamic Island", with the subline "Aantal dat wacht, het oudste item en hoe lang het wacht. Zonder geluid."
- **Stille uren:** a toggle plus from and to times (default 22:00–07:30), with the subline "Geen meldingen. De Live Activity telt stil door."
- **Toestellen:** a device list with "laatst gezien {time}" and "Verwijder".

### Verbindingen (W5, W5b, W5c, V1)

Grouped by kind, in this order. Each group header carries a subline: Issues "waar je werk staat", Code "PR-status bij een merge-vraag", Fouten "gebruikersfeedback", Callbacks "wekken de vraagsteller direct".

| Kind | NL label | EN label | v1 providers | Shown per connection |
| --- | --- | --- | --- | --- |
| `issues` | Issues | Issues | Linear, GitHub Issues | account, sources as chips "Haalt op → {sectie}: {filter}", "+ bron" |
| `code` | Code | Code | GitHub (PRs) | "CI, mergebaar en "head verschoven" bij elk item met een PR" |
| `errors` | Fouten | Errors | Sentry | org, the Feedback source |
| `callback` | Callbacks | Callbacks | signed webhook | the secret's last 4 characters, the last delivery; plus the line "{n} open items hebben een eigen callback" for per-item callbacks |

- **Shared OAuth:** one GitHub OAuth grant serves both Issues and Code. Its second row reads "via je GitHub-koppeling".
- **Status chips:** "Verbonden" / "Connected", "Fout" / "Error", "Actief" / "Active".
- **Errors:**

  | Error | NL | EN | Action |
  | --- | --- | --- | --- |
  | Revoked | "toegang ingetrokken op {date}" | "access revoked on {date}" | "Opnieuw verbinden" / "Reconnect" (iOS: "Verbind" / "Connect") |
  | Sync failed | "laatste ophaalpoging mislukt" | "last sync failed" | — |

- **"+ Verbinding" (W5c):**
  - Step 1 asks "Wat wil je koppelen?" / "What do you want to connect?" with the four kinds. Each kind has a one-line purpose and its provider chips; "Jira en GitLab: later." / "Jira and GitLab: later." sits underneath.
  - Step 2 picks the provider. OAuth opens in a system sheet on iOS and as a redirect on web.
- **Webhook created (W5b):** a modal "Webhook toegevoegd" with the copy "Bewaar dit geheim nu; je ziet het maar één keer. Helm ondertekent elk antwoord ermee, zodat de ontvanger kan nagaan dat het van jou komt.", a mono secret with "Kopieer", the footnote "Kwijt? Maak later een nieuw geheim.", and the button "Ik heb het bewaard". After that, only the last four characters are shown.
- **Agents via MCP:** each agent shows its client name, "{n} items · laatst {time}" and "Intrekken". "Agent koppelen" shows `https://helm.appelent.nl/mcp` with a copy action.

### Routes (W6, V2, V3)

- **List:** one row per section, with its generic actions as chips. Each chip shows the provider's small mark.

  | Action | NL chip |
  | --- | --- |
  | `issue.comment` | "Issue-opmerking" |
  | `issue.label` | "Issue-label → {label}" |
  | `issue.state` | "Issue-status → {state}" |
  | `error.status` | "Fout: Doen → opgelost, Niet doen → genegeerd" |
  | `callback.notify` | "Callback {name}" |

  "Doen → nieuw issue" is an `issue` create on Feedback. The header note is "Altijd ook: ophalen via MCP". Nieuw and Triaged show "Velden direct in het issue (Linear of GitHub)" and are fixed.
- **Route detail:**
  - The ordered actions, each with its template or target and "Wijzig".
  - "+ Actie".
  - "Probeer met laatste antwoord", which sends with a test marker (see "Open runtime questions").
  - "Laatste 7 dagen: {n} geleverd, {m} mislukt", where the failed count links to Beantwoord, filtered.
- **Default issue comment template:** one text per language. NL: `[Helm] {naam}: {keuze}. {notitie}`. EN: `[Helm] {name}: {choice}. {note}`. The text used follows the user's locale.
- **Callback actions** send only "item X has an answer"; the asker reads the answer through MCP. The route detail says so under the action.

### Secties and Account

- **Secties:** a show or hide toggle per section. A hidden section leaves Nu and the navigation, but its items still exist and still reach agents.
- **Account:** name, Clerk account, sign out. Not drawn; use the shared AppElent account component.

## Onboarding (O1, O2)

Shown in Nu until the first item arrives:

- **Title:** "Welkom bij Helm".
- **Intro:** "Hier komt alleen wat jouw beslissing of jouw handen nodig heeft. Je agents zetten het hier neer; jij antwoordt, en Helm brengt het antwoord terug."

| Step | Title | Body | When done |
| --- | --- | --- | --- |
| 1 | "Verbind je issues" | "Linear of GitHub Issues. Nieuw en Triaged lezen hier mee." | "Klaar" |
| 2 | "Laat je agents hier posten" | MCP URL with copy, and "Hoe?" (opens setup help) | — |
| 3 | "Kies waar je antwoorden heen gaan" | — | "Later" |

Only step 2 is needed. The current step has an accent border. The footer reads "Je ziet dit tot het eerste item binnenkomt. Sentry kan ook, onder Instellingen › Verbindingen."

## States

| State | Copy and behaviour |
| --- | --- |
| Loading (S2) | A skeleton in the row shape (tile, two text lines, meta). Keep existing content on refresh. |
| Empty Nu (S1) | "Niets wacht op jou", subline "Bijgewerkt om {time}.", and the button "Bekijk Triaged". |
| Empty section | "Niets in {sectie}." and a link to Beantwoord for that section. |
| Provider unreachable (S3) | Banner: "**{provider} antwoordt niet.** Nieuw en Triaged kunnen even niet laden. Je items in Nu staan er wel." Action "Opnieuw". |
| Pending (S4) | See "Answering flow". |
| Delivery failed (S5) | See "Beantwoord". |
| Recent confirmation (S7, F2) | See "Recent confirmation". |
| Offline (iOS) | Banner "Offline. Je ziet de laatste stand; antwoorden gaan door zodra je weer verbinding hebt." Answers wait locally until online; only the undo window counts. |
| Long text | Titles and questions ellipsize in rows and wrap fully in the detail. Mono SHAs and index names break anywhere. |

## Live Activity (P7, P8)

- Starts by push when the first item opens, if enabled. Ends when the count reaches 0. iOS limits a Live Activity to 8 hours active; while items remain open, the server restarts it by push.
- **Lock screen:**
  - App mark and "Helm".
  - Right: "{n} wachten".
  - Headline: the oldest item's title.
  - Subline: "{sectie} · oudste, wacht {age}", with the age in accent.
  - A counter row: icon plus count for the top 4 sections, then "+{rest}".
- **Dynamic Island:**

  | Mode | Content |
  | --- | --- |
  | Compact | Mark plus count on the left; the oldest age in accent on the right. |
  | Minimal | Mark with a count badge. |
  | Expanded | "{n} wachten op jou", "oudste {age}", the oldest title, "{sectie} · {app} · daarna {next}", and the button "Open in Helm". |

  No answer buttons. A tap anywhere deep-links to the oldest item.

## MCP views (M1–M6)

Helm's MCP server ships MCP Apps views (`@modelcontextprotocol/ext-apps`), built like Gather and Foundry (`src/lib/mcp/views/`, one bundled HTML resource, standard `docs/standards/mcp.md` "Views"). They let a decision card show, and be answered, inside Claude, OpenBot or any host that renders MCP Apps. Data model: v2.2.

### General

- **Style:**
  - Host style variables first (`--color-background-primary`, `--color-text-primary`, `--color-border-primary`, `--font-sans`, `--border-radius-md`, …), with Helm tokens as the fallback through `light-dark()`.
  - The theme follows the host (`color-scheme: light dark`), and the body is transparent.
  - The accent stays Helm amber: `light-dark(#9A5800, #F5B851)` for text and `#F2A93B` for fills.
- **Width:** a fluid layout from 320 px to 720 px. Boards are drawn at 360 (narrow: phone, OpenBot) and 640 (Claude column). Fullscreen mode (when the host supports it) caps at 720 px and centres. Below 420 px, option cards keep the label, consequence and button on two lines; nothing scrolls sideways.
- **Container:** one card with a 1 px border, radius 14 and padding 12. The eyebrow row has the Helm mark (16 px), "Helm · {sectie}" in accent, and the wait chip on the right.
- **Language:** `profiles.locale` (NL or EN); the UI strings come from the same catalogs as the app (see Languages). Item text arrives as written by the agent.
- **Text fallback:** every view tool also returns `structuredContent` and a plain-text version for hosts without views. That text holds the title, question, options with consequence, the recommendation, and the Helm link.
- **Links:** they open through `openLink`, `http(s)` only. "Open in Helm ↗" deep-links to `https://helm.appelent.nl/i/<itemId>`; on iOS the universal link opens the app.
- **Focus:** while a call runs, buttons get `aria-disabled` rather than `disabled`, so keyboard focus stays.
- **Model context:** after an answer, the view sends `updateModelContext`: "{user} answered {ID}: {choice}." The agent then knows without being told.

### `show_item` (M1, M2, M3)

Input: `itemId`. Content, in the order of the app's item detail and condensed:

1. The eyebrow ("Helm · {sectie}", wait chip).
2. The title.
3. Chips: app, ID, PR status, "blokkeert werk".
4. The question.
5. "Waarom jij".
6. The note field.
7. Option cards: label, "Advies" chip, consequence, and a small button "Kies" / "Pick".
8. Links (ref kinds, compact chips).
9. A footer: "Gepost door {agent}" and "Open in Helm ↗".

Summary and details are left out to keep the card short; "Open in Helm" has them.

- **Answerable kinds** (Keuzes, Testen, Met de hand, Feedback, Twijfel and Nieuw): tapping "Kies" holds the answer for 5 seconds with "Ongedaan maken" (approved choice 3). Only then does it call the app-only tool `answer_item` (write scope, hidden from the model). The answer is then stored and delivered exactly as in the app (routes, callback).
- **Kinds `merge`, `release`, `design`, `datamodel`** (M2): the options show without buttons, at reduced emphasis. They are followed by a dashed notice and one full-width primary button "Open in Helm ↗":

  | Kind | NL | EN |
  | --- | --- | --- |
  | merge / release | "Mergen en uitrollen vragen Face ID of opnieuw inloggen; dit beantwoord je in Helm." | "Merging needs Face ID or a fresh sign-in, so you answer this one in Helm." |
  | design / datamodel | "Een ontwerp of datamodel bekijk je op het volle scherm in Helm." | "You review a design or data model full screen in Helm." |

- **States (M3):**

  | State | NL | EN |
  | --- | --- | --- |
  | Undo window | "{optie}" with a countdown ring and "Ongedaan maken" | "{option}", "Undo" |
  | Sent | "**{optie}** · {tijd}" with the subline "Verstuurd: {route actions}" | "Sent: {route actions}" |
  | Answered elsewhere | "Al beantwoord in Helm om {tijd} ({keuze})." | "Already answered in Helm at {time} ({choice})." |
  | Withdrawn | "De agent heeft deze vraag ingetrokken." | "The agent withdrew this question." |
  | Read-only token (no write scope) | All options read-only, plus "Open in Helm ↗" | — |
  | Send failed | "**Niet verstuurd.** Helm was niet bereikbaar. Je keuze en notitie staan nog klaar." with "Opnieuw" | "**Not sent.** Helm could not be reached. Your choice and note are kept." with "Try again" |
  | Loading | A two-line skeleton in the card shape | — |

  The answer is checked against the item's current status on the server; a stale card never overwrites a newer answer.

### `show_inbox` (M4, M5)

No input; optional `section`.

- **Header:** "{n} wachten op jou", then "oudste {age} · {k} blokkeren werk", and "bijgewerkt {tijd}" in the eyebrow.
- **Sections:** grouped Beslissen · Doen · Bekijken. Each row has its icon, name and count; a "blokkeert werk" count chip appears when it is above 0. Empty sections are hidden, and Triaged shows only "{n} twijfel".
- **Expanding a section:** it shows its 3 oldest items (title, then "{app} · {ID} · {wait}") and "+ {n} meer".
- **Opening an item:** tapping it shows its `show_item` card inside the same view, with a back row "← Inbox · {sectie}". There is no new tool call for the model; the view fetches the item through the app-only `get_item`.
- **Footer:** "Tik op een item voor de kaart" / "Tap an item for its card", and "Open Helm ↗".
- **Empty:** "Niets wacht op jou." / "Nothing is waiting on you."

### `show_connections` (M6)

Status only, with no actions besides "Open Helm ↗".

- **Header:** "Alles verbonden" / "All connected", or "{n} verbinding(en) heeft/hebben aandacht nodig" / "{n} connection(s) need attention".
- **Body:** grouped by kind (Issues, Code, Fouten, Callbacks, Agents via MCP). Each connection has its provider name, a subline (account, last sync or the error) and a status chip ("Verbonden", "Fout", "Actief").
- **Footer:** "Herstellen kan alleen in Helm" / "Fix it in Helm".

### Tools (for APP-1048)

| Tool | Visible to | Scope | Purpose |
| --- | --- | --- | --- |
| `show_item` | model and view | `helm:read` | the card |
| `show_inbox` | model and view | `helm:read` | the inbox |
| `show_connections` | model and view | `helm:read` | connection status |
| `get_item` | view only | `helm:read` | open a card from the inbox |
| `answer_item` | view only | `helm:write` | answer from a card; refused for merge, release, design and datamodel |

Verify: a component test per view that writes (`show_item`, `show_inbox` → card), covering success, undo, a retry after a failure, and the read-only state. Screenshots at 360 and 640, light and dark, in NL and EN.

## Languages (G1, G3, G4)

- **Locales:** `nl` and `en` from v1. `profiles.locale` defaults to the device or browser language. It is set in Instellingen › Account › "Taal · Language" with a segmented control: Systeem / System, Nederlands, English. The helper text reads: "Helm en je agents gebruiken deze taal. Nieuwe items komen in deze taal binnen; bestaande items blijven zoals ze zijn. Route-teksten (zoals een opmerking op een issue) hebben een versie per taal."
- **UI strings** live in message catalogs (NL and EN). Item text (title, question, why, summary, options) is written by the agent in the user's locale and is never translated by Helm.
- **Dates and times** follow the locale: "29 nov 12:41" or "29 Nov 12:41". Wait times are "<1 min" under a minute, "12 min" under an hour, "26u" / "26h" under 48 hours and "10d" after, in both.
- **Layout check:** G1 and G3 show the English strings fit. English labels run up to about 30 % longer, so buttons and chips never truncate. Row titles and questions ellipsize; option buttons grow.

Fixed strings, NL → EN:

| NL | EN |
| --- | --- |
| Nu | Now |
| Secties | Sections |
| Beantwoord | Answered |
| Instellingen | Settings |
| Beslissen · Doen · Bekijken | Decide · Do · Review |
| Design & datamodel | Design & data model |
| Mergen | Merge |
| Testen | Test |
| Uitrollen | Release |
| Met de hand | By hand |
| Keuzes | Decisions |
| Feedback | Feedback |
| Nieuw | New |
| Triaged | Triaged |
| Twijfel | Unsure |
| {n} wachten op jou · oudste {age} | {n} waiting on you · oldest {age} |
| {k} blokkeren werk / blokkeert werk | {k} blocking work / blocks work |
| Langer dan een week · Deze week · Laatste 48 uur | Older than a week · This week · Last 48 hours |
| Alles · Blokkeert | All · Blocking |
| Waarom jij | Why you |
| Antwoord | Answer |
| Advies | Recommended |
| Notitie voor de agent (mag leeg) | Note for the agent (optional) |
| Links | Links |
| Bekijk | View |
| Klopt | Looks right |
| Ga door / Ga door zonder mij | Go ahead / Go ahead without me |
| Kies app · Kies soort | Choose app · Choose type |
| Ongedaan maken | Undo |
| Versturen… | Sending… |
| Bevestig dat jij het bent. | Confirm it's you. |
| Doorgaan · Annuleer | Continue · Cancel |
| Verwerkt · Bezig · Niet aangekomen | Done · In progress · Not delivered |
| Item heropenen · Opnieuw versturen | Reopen item · Send again |
| Niets wacht op jou | Nothing is waiting on you |
| Welkom bij Helm | Welcome to Helm |
| Verbindingen · Routes · Account | Connections · Routes · Account |
| Issues · Code · Fouten · Callbacks | Issues · Code · Errors · Callbacks |
| Opnieuw verbinden | Reconnect |
| Stille uren | Quiet hours |
| Standaard uit | Off by default |

## Tokens (proposal approved with the canvas)

| Token | Dark | Light |
| --- | --- | --- |
| bg | #0E1013 | #F5F6F8 |
| bg-2 (sidebar, detail) | #121519 | #FFFFFF |
| surface | #171A1F | #FFFFFF |
| surface-2 | #1F232A | #F1F3F6 |
| surface-3 | #262B33 | #E8EBEF |
| line | #232830 | #E6E9ED |
| line-2 | #30363F | #D6DBE1 |
| text | #ECEEF1 | #14171C |
| text-2 | #A3ACB8 | #57606C |
| text-3 | #6E7783 | #8A929D |
| accent (fills) | #F2A93B | #F2A93B |
| accent-text | #F5B851 | #9A5800 |
| on-accent | #1C1406 | #1C1406 |
| accent-soft | rgba(242,169,59,.11) | rgba(242,169,59,.14) |
| ok | #46C083 | #1E9A5C |
| danger | #F0705F | #CF4336 |
| selected row | #1C2027 | #FFF5E6 |

App dot colours:

| App | Colour |
| --- | --- |
| Gather | #3FB97A |
| Foundry | #E9743A |
| Arcade Club | #9B87F5 |
| Fairway | #3FA9D6 |
| Developer Home and other apps | #8A94A3 |

Unknown apps get a stable hash colour from a fixed set of 8.

- **Type:** the system font (SF Pro on Apple, Inter elsewhere); SF Mono or JetBrains Mono for IDs and SHAs.
  - Web: page title 22/650, item title 21/650, question 17/650, body 13.5–14, meta 11.5–12.5, section labels 11 uppercase with 0.07em tracking.
  - iOS: the system text styles (Large Title 34, Body 17, Subheadline 15, Footnote 13) with Dynamic Type.
- **Radius:** 8 for buttons and inputs, 12 for cards and options, 14 for panels and grouped lists; iOS uses system grouped insets.
- **Spacing:** steps of 4.
- **Icons:** one family, stroke 1.75: SF Symbols on iOS, and Lucide on web with the matching glyphs.

| Section | SF Symbol | Lucide |
| --- | --- | --- |
| Nieuw | `tray` | `inbox` |
| Triaged | `checklist` | `list-checks` |
| Design & datamodel | `pencil.and.ruler` / `tablecells` | `pen-tool` / `table` |
| Mergen | `arrow.triangle.merge` | `git-merge` |
| Testen | `flask` | `flask-conical` |
| Uitrollen | `arrow.up.to.line` | `arrow-up-to-line` |
| Met de hand | `wrench.adjustable` | `wrench` |
| Keuzes | `signpost.right` | `signpost` |
| Feedback | `text.bubble` | `message-square-text` |
| Twijfel | `questionmark.circle` | `circle-help` |
| App mark | a ship's wheel (custom; see the canvas logo) | |

## Data bindings (model v2)

| UI | Field |
| --- | --- |
| Section, row icon | `items.section`, `items.kind` |
| Title, question, why, summary, details | `title`, `question`, `why`, `summary`, `details` |
| Options, advice | `options[label, consequence]`, `recommended` |
| Blocks-work chip and orange | `blocksWork` |
| Duration | `estimateMinutes` (Met de hand, Testen) |
| Wait time and sort | `createdAt` (pulled: source `createdAt`) |
| Links | `refs[{kind, provider, externalId, url}]` (issue, pr with headSha, thread, design, error), plus `links` |
| PR status, head moved | Code connection adapter, live for the `pr` ref |
| Connection groups | `connections.kind`, `connections.provider` |
| Route actions | `routes.actions` (`issue.comment`, `issue.label`, `issue.state`, `error.status`, `callback.notify`) |
| Language | `profiles.locale` |
| Twijfel reason | `uncertainty` note, or derived checks for pulled issues |
| Footer origin | `origin` (MCP client name or source) |
| Beantwoord states | `deliveries.state` aggregated per answer |
| Settings | `settings`, `devices`, `connections`, `sources`, `routes` |

## Not drawn, build to these rules

- **iPhone Nieuw:** the same as the T1 list, without the segment.
- **iPhone item detail for Design & datamodel and Uitrollen:** P2's layout, with the W2 callout.
- **Web Beantwoord full page:** the S6 list in the list column; detail as B2 in the detail pane.
- **Account tab:** the shared AppElent component.
- **Secties tab:** toggles as in W4.
- **Error toasts:** for issue edits in Triaged, "Kon {veld} niet aanpassen in {provider}." with the action "Opnieuw".

## Verify (for the build PRs)

- Screenshots per board ID, in light and dark, on web at 1280 and 390, and on the iOS simulator.
- Check states S1–S7, offline, and a long title.
- Keyboard on web.
- Swipe, long press and Face ID cancel on a device.
- Dynamic Type at the largest accessibility size on P1 and P2.

## Open runtime questions (Head of Engineering)

- **Test deliveries:** "Probeer met laatste antwoord" needs a way for the receiver to recognise a test delivery. The proposal is `test: true` in the webhook payload and no issue write for tests.
- **Stack threshold:** two or more items, per section, app and wait group. Confirm this performs well with live issue pulls.
