# Helm: issue sources for Nieuw and Triaged, final design companion

[Claude] Designer, 4 Dec 2026, for APP-1096. Approved on 4 Dec 2026: "Goedkeuren", all six choices A and the data model as proposed. The Head of Engineering (OpenBot) answered under Eric's delegation of 4 Dec ("Alles wat hij zegt dat door kan mag door"). Build from this file; the study is the visual reference.

| | Link |
| --- | --- |
| Final study | [sources_final.html](sources_final.html) |
| Round 1 (deciding round) | [sources_round1.html](sources_round1.html) · https://claude.ai/artifact/Ny3JJDk9CvUjg5mZAXRv2r |
| Issue | APP-1096 |
| Builds on | [helm_final.md](../helm_final.md): Verbindingen (W5, V1), Provider unreachable (S3), Triaged (W3, T1), Tokens |

Board IDs below (W7, W8, V5, …) match the labels in the study.

## Decisions

1. **Place:** sources live under their connection: Instellingen › Verbindingen › {provider} › Bronnen (W7, V4). No separate Bronnen tab. W5's "Beheer" and "+ bron" open this page.
2. **Rule:** structured fields (team, project, with label, without label, status, assigned to, time). No Linear saved views in v1.
3. **Unsure (Twijfel):** per Triaged source, the user ticks a label and/or empty fields. Nothing ticked: Triaged never reaches Nu.
4. **Row fields:** per source. App from project, team or a label prefix; Soort and Risico from a Linear label group, or hidden. Prioriteit always from Linear.
5. **Start:** connecting creates no source. The empty state offers three examples that only prefill the form (W7b).
6. **Limit:** at most 200 issues per source, oldest first, with a warning when testing (W9c).

Nothing in the code may assume team APP, Eric's labels (`needs-triage`, `app:*`, `ready-for-human`) or the factory workflow. The examples use only what every Linear workspace has.

## Information architecture

| Place | Web | iOS |
| --- | --- | --- |
| Connection page | `/settings/connections/<connectionId>`, breadcrumb "Instellingen › Verbindingen › {provider}" (W7) | Push from Verbindingen (V4) |
| New source | `/settings/connections/<connectionId>/sources/new` | Modal form (V5 with empty values) |
| Edit source | `/settings/connections/<connectionId>/sources/<sourceId>` (W8) | Modal form (V5) |
| Test | Panel right of the form (W8) | Row "Test" in the form, opens a sheet (V6) |
| Multi-value pickers | Token input with a menu and search | Pushed list with search and checkmarks (V7) |

At 1024–1279 px the test panel moves under the form. Below 1024 px it is a full-width section after "Velden op de rij".

## Connection page (W7, V4)

- **Header:** provider mark, "{provider}" and the status chip ("Verbonden", "Fout"), sub "Werkruimte {account} · OAuth · laatst opgehaald {time}". Web action: primary "+ Bron".
- **Group "Bronnen"**, header note "welke issues Helm in Nieuw en Triaged zet · elke 5 minuten". One row per source, in creation order:
  - Tile with the target section's icon (`inbox` for Nieuw, `list-checks` for Triaged); a danger tile with `alert` when the last sync failed.
  - Name, then the target chip "Nieuw" or "Triaged" with its icon.
  - The rule in one line, generated from the filter (see "Rule sentence"). For Triaged with unsure set, a second line "Twijfel: {…}".
  - Status line: count chip "{n} issues" (ok tint for Nieuw, neutral for Triaged), "{k} twijfel" chip (accent) when k > 0, "opgehaald {time}".
  - Failed: chip "Ophalen mislukt om {time}" (danger) and `lastError` in plain words, plus "De {n} issues die er al stonden blijven staan." The row's "Bewerk" becomes primary.
  - Disabled source (`enabled: false`): name in text-2 and the chip "Uit".
  - Action "Bewerk" (web); chevron (iOS).
- Last row: "Bron toevoegen · begin leeg of met een voorbeeld".
- **Group "Ook via deze verbinding":** "Antwoorden op Nieuw en Triaged · velden direct in het issue" → Routes; "Issue-opmerkingen en labels uit routes · {n} routes".
- **Footer:** "Verbinding verwijderen haalt ook de bronnen en hun issues uit Helm weg. In Linear verandert niets." with the ghost danger button "Verbinding verwijderen".
- **iOS (V4):** large title "{provider}", sub "{account} · laatst opgehaald {time}". Group "Bronnen" rows: name, sub "{Sectie} · {n} issues · {k} twijfel" or "Ophalen mislukt om {time}" in danger. "Bron toevoegen" in accent. Footer "Helm haalt elke 5 minuten op. Nieuw komt in Nu; Triaged alleen bij twijfel." Group "Verbinding": Account, "Verbinding verwijderen" (danger).

### No source yet (W7b)

Empty state inside the Bronnen group: icon `filter`, "Nog geen bron", body "Nieuw en Triaged blijven leeg tot je zegt welke issues erin horen. Begin leeg of met een voorbeeld; je past het aan voordat je bewaart." Three example cards and the button "Lege bron". Footnote: "Voorbeelden gebruiken alleen wat elke Linear-werkruimte heeft (status, toegewezen, datum). Labels en teams kies je zelf."

| Example (NL / EN) | Section | Filter it prefills |
| --- | --- | --- |
| Nog niet getriaged / Not triaged yet | Nieuw | status type `triage` (Linear's Triage state); created more than 1 hour ago |
| Onlangs getriaged / Recently triaged | Triaged | status types `unstarted`, `started`; updated within 7 days; unsure: empty Prioriteit |
| Mijn open issues / My open issues | Triaged | assigned to me; status types `backlog`, `unstarted`, `started` |

Status presets resolve to the team's state ids when a team is chosen; with "Alle teams" they filter by state type.

## Source form (W8, V5)

Field order and controls. Labels NL / EN.

| Field | Control (web) | Control (iOS) | Default | Stored as |
| --- | --- | --- | --- | --- |
| Naam / Name | text input, required, max 60 | text row | example name or empty | `name` |
| Zet issues in / Put issues in | segmented Nieuw · Triaged, hint "Nieuw komt altijd in Nu. Triaged alleen bij twijfel." | segmented | Nieuw | `section` |
| Team | menu, "Alle teams" first | push list | Alle teams | `filter.team` |
| Project | menu, "Alle projecten" first | push list | Alle projecten | `filter.project` |
| Met label / With label | token input, any of; empty shows "geen eis" | push list, multi | none | `filter.labels` |
| Zonder label / Without label | token input | push list, multi | none | `filter.excludeLabels` |
| Status | token input; empty means every state except completed and canceled | push list, multi | none | `filter.states` |
| Toegewezen aan / Assigned to | menu: Iedereen, Mij, Niemand, then people | push list | Iedereen | `filter.assignee` (`"me"`, `"none"` or a user id) |
| Tijd / Time | menus [Aangemaakt / Bijgewerkt] [in de laatste / langer dan] number [uur / dagen] + "geleden" for "langer dan" | push screen with the same parts | none | `filter.age` |
| Twijfel (Triaged only) | checkbox "Het issue heeft label {token}"; checkbox "Een veld is leeg: {tokens}" (Prioriteit, Project, Toegewezen, Schatting) | rows "Label", "Leeg veld" | off | `unsure` |
| App | menu: Project, Team, Label met voorvoegsel (+ prefix input, example "app:helm → Helm"), Niet tonen | push list | Project | `fields.app` |
| Prioriteit | text "Uit Linear" | — | — | — |
| Soort / Type | menu: Labelgroep (+ group menu), Niet tonen | push list | Niet tonen | `fields.type` |
| Risico / Risk | menu: Labelgroep (+ group menu), Niet tonen | push list | Niet tonen | `fields.risk` |

- Hints under fields: "Een issue dat niet meer past, verdwijnt bij de volgende ophaalronde uit {sectie}." under Tijd; "Niets aangevinkt: Triaged komt nooit in Nu. De reden staat als chip op de rij ("label twijfel", "geen prioriteit")." under Twijfel.
- Group headers and notes: "Welke issues" · "alles moet kloppen"; "Twijfel" · "dan staat het issue ook in Nu"; "Velden op de rij" · "hoe Helm jouw issues leest".
- The Twijfel group is hidden when the section is Nieuw (its values are kept in the form until save, then dropped).
- Label tokens show the Linear label colour dot. Pickers show label group names ("groep Type") and search.
- **Footer (web):** "Bron verwijderen" (danger text with trash icon, left; hidden for a new source), "Annuleer", primary "Opslaan". **iOS:** nav "Annuleer" · "Bron" · "Bewaar"; red "Bron verwijderen" row at the bottom.
- **Clean form:** Opslaan / Bewaar disabled. **Dirty:** enabled; the subtitle reads "niet bewaarde wijzigingen".
- **Invalid (W9e), on save:** missing name: "Geef de bron een naam."; a label, team, project, state or person that no longer exists: the token turns danger and the hint reads "Label "{naam}" bestaat niet meer in Linear. Haal het weg of kies een ander." (same pattern for the other fields). Focus moves to the first invalid field.
- **Leaving dirty (W9f):** dialog "Wijzigingen weggooien?", body "Je hebt {velden} aangepast. Die zijn nog niet bewaard.", buttons "Verder bewerken" and "Weggooien" (danger). iOS: the system action sheet with the same copy.
- **Delete (W9g):** dialog ""{naam}" verwijderen?", body "De {n} issues die deze bron in {sectie} zette, verdwijnen uit Helm. In Linear verandert niets.", buttons "Annuleer" and "Verwijder" (danger). Deleting closes the source's open items.
- After save: back to the connection page, toast "Bron bewaard. Helm haalt nu op." and an immediate sync of that source.

## Test (W8 right, W9a–d, V6)

Test runs the current, unsaved form against the provider and stores nothing.

- Runs on open of an existing source and on "Test opnieuw" / "Test"; not on every keystroke.
- **Result header:** "{n} issues passen", sub "getest om {time} · {k} twijfel".
- **Rows (top 5 web, grouped on iOS):** ID in mono, title (one line, ellipsis), then a meta line exactly as the row will show in Triaged: the unsure reason chip, priority bars and label, the app dot and App, state, Soort. iOS groups "Twijfel · komt in Nu" first, then "Alleen in Triaged" (or "In Nieuw").
- Footer: "+ {n} meer. Test bewaart niets; Helm haalt na Opslaan elke 5 minuten op." Under the panel: "Rijen tonen wat Helm in {sectie} zou laten zien: twijfelreden, prioriteit, App en Soort volgens "Velden op de rij"."
- **Loading (W9a):** header "Testen…", sub "{provider} vragen", three skeleton rows; "Test opnieuw" disabled.
- **None (W9b):** "Geen issues passen", body "Er past nu niets. Dat mag: de bron vult zich zodra een issue past. Klopt dat niet, kijk dan naar team, status en "Met label"."
- **Too broad (W9c):** accent box "**{n} issues passen.** Helm toont er hoogstens 200, de oudste eerst. Maak de regel smaller, bijvoorbeeld met een status of tijd." Header "200 van {n}". Saving is still allowed.
- **Failed (W9d):** danger box "**{provider} antwoordt niet.** Er is niets bewaard of veranderd. Probeer het zo opnieuw." with "Opnieuw"; revoked token: "**Toegang tot {provider} is ingetrokken.** Verbind opnieuw; je bronnen blijven bewaard." with primary "Opnieuw verbinden".

Unsure reason chips (NL / EN): "label {naam}" / "label {name}", "geen prioriteit" / "no priority", "geen project" / "no project", "niet toegewezen" / "unassigned", "geen schatting" / "no estimate". When several apply, show the first in this order.

## Outside settings

- **Nieuw with no source (W9h):** empty state "Nieuw heeft nog geen bron", body "Kies in {provider} welke issues hier horen. Helm haalt ze daarna elke 5 minuten op.", primary "Bron maken" (opens the connection page, or "+ Verbinding" without an issues connection). Triaged uses the same with its own name.
- **Sync failed (W9i):** the existing S3 banner at the top of Nu, with this copy: "**Nieuw en Triaged kunnen niet laden.** Bron "{naam}": {lastError in plain words}. Je items in Nu staan er wel." Actions "Bekijk bron" and "Verberg". EN: "**New and Triaged cannot load.** Source "{name}": {error}. Your items in Now are still here." / "View source", "Hide". Rows already shown stay.
- **Rows:** pulled issues render as the existing `TriageIssue` rows (W3, T1). `reason` is the unsure reason when set, otherwise "{state} · {provider}".

## Sync behaviour (for the adapter)

- A Convex cron every 5 minutes runs each enabled `issueQuery` source with the connection's token, refreshing it through `convex/lib/oauth.ts` when expired.
- Upsert one `items` row per issue, `dedupeKey = "{provider}:{issue id}"`, `origin {type: "pull", sourceId, externalId}`, `section` from the source, `sourceCreatedAt` from the provider, `refs[issue]` with the URL.
- An issue that no longer matches closes its row. If another source of the same owner matches, the row moves to that source's section instead. When two sources match, Nieuw wins over Triaged.
- An answered row whose issue now matches another section stays answered in its old section while any delivery of its answer is pending or failed, so "Niet aangekomen" stays visible and a retry is not dropped. Hiding the S5 banner with "Verberg" does not change this. The row moves, open, at the next sync after "Opnieuw versturen" succeeds, or after "Item heropenen".
- At most 200 issues per source, oldest `createdAt` first.
- Success sets `lastSyncAt`, `lastCount`, `lastUnsureCount` and clears `lastError`. Failure sets `lastError` and leaves rows in place.

## Data model (approved)

Existing data: `sources` is written nowhere and empty, so no migration. `items` gains one optional field; existing rows stay as they are.

```ts
sources: {
  owner, connectionId, kind, section, cursor, lastSyncAt, lastError, createdAt,
  name: string,
  enabled: boolean,
  updatedAt: number,
  filter: {
    project?: string, labels?: string[], states?: string[],
    assignee?: string,                 // "me" | "none" | provider user id
    team?: string,                     // provider team id; unused for GitHub
    excludeLabels?: string[],
    age?: { field: "created" | "updated", op: "olderThan" | "within", hours: number },
  },
  unsure?: {                           // section "triaged" only
    labels?: string[],
    missing?: ("priority" | "project" | "assignee" | "estimate")[],
  },
  fields?: {
    app?: { from: "project" | "team" | "labelPrefix", prefix?: string },
    type?: { labelGroup: string },
    risk?: { labelGroup: string },     // label names map to low | med | high, else hidden
  },
  lastCount?: number,
  lastUnsureCount?: number,
}
// new index: by_owner_enabled

items: {
  // pulled issues use: app (from fields.app), tier (from fields.risk),
  // uncertainty (the unsure reason), sourceCreatedAt, refs[issue]
  issue?: {
    priority?: "urgent" | "high" | "medium" | "low",
    type?: string,                     // label name, free text
    state?: string,
  },
}
```

`@helm/core`: `TriageIssue.type` becomes `string`; `unsure` accepts the reasons above; `waitsOnUser` is `false` for pulled issues.

## Strings to add to `messages.ts` (NL / EN)

| NL | EN |
| --- | --- |
| Bronnen | Sources |
| welke issues Helm in Nieuw en Triaged zet · elke 5 minuten | which issues Helm puts in New and Triaged · every 5 minutes |
| Bron · + Bron · Bron toevoegen | Source · + Source · Add source |
| Nog geen bron | No source yet |
| Lege bron | Empty source |
| Naam · Zet issues in | Name · Put issues in |
| Welke issues · alles moet kloppen | Which issues · all must match |
| Team · Project · Met label · Zonder label · Status · Toegewezen aan · Tijd | Team · Project · With label · Without label · Status · Assigned to · Time |
| Alle teams · Alle projecten · geen eis | All teams · All projects · no requirement |
| Iedereen · Mij · Niemand | Anyone · Me · No one |
| Aangemaakt · Bijgewerkt · in de laatste · langer dan · uur · dagen · geleden | Created · Updated · in the last · more than · hours · days · ago |
| Twijfel · dan staat het issue ook in Nu | Unsure · then the issue also shows in Now |
| Het issue heeft label · Een veld is leeg | The issue has label · A field is empty |
| Velden op de rij · hoe Helm jouw issues leest | Row fields · how Helm reads your issues |
| Label met voorvoegsel · Labelgroep · Niet tonen · Uit Linear | Label with prefix · Label group · Hide · From Linear |
| Test · Test opnieuw · Testen… | Test · Test again · Testing… |
| {n} issues passen · Geen issues passen | {n} issues match · No issues match |
| Opslaan · Bewaar · Annuleer · Bron verwijderen · Verwijder | Save · Save · Cancel · Delete source · Delete |
| Wijzigingen weggooien? · Verder bewerken · Weggooien | Discard changes? · Keep editing · Discard |
| Ophalen mislukt om {time} | Sync failed at {time} |
| Nieuw en Triaged kunnen niet laden. | New and Triaged cannot load. |
| Bekijk bron · Bron maken | View source · Create source |
| Bron bewaard. Helm haalt nu op. | Source saved. Helm is fetching now. |

All other copy in this file has the same NL / EN pairing rule: write the EN alongside the NL in the catalog; V8 shows the English fits.

## States checklist

Connection with sources, with none, with a failed source, with a disabled source; form new, clean, dirty, invalid, saving; test loading, results, none, too broad, failed, revoked; leave dirty; delete; Nieuw empty without source; sync-failed banner; long names (ellipsis in rows, wrap in the form); light and dark; NL and EN.

## Verify (for the build PR)

Screenshots of W7, W7b, W8 and W9a–i on web at 1280 and 390, and V4–V8 on the iOS simulator, light and dark, plus one English run. Keyboard: the form is reachable by Tab in field order; Enter in a token input adds the token; Esc closes menus.
