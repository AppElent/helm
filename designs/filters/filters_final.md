# Inbox filters: final

APP-1943, 22 Dec 2026. Build from this companion. The study is [filters_round1.html](filters_round1.html) ([claude.ai preview](https://claude.ai/artifact/KrgwaVCFH1r4NktKrGr67c)), with renders in [round1/](round1/). Screenshots of the built web version are in [result/](result/).

Under the factory rules of 22 Dec 2026, a design card is only for a choice that is hard to change later. All four choices here are client-side and easy to change, so the design card was closed as obsolete and recommendation A was built. Eric can change any of them afterwards.

This replaces decision 6 of [helm_final.md](../helm_final.md) ("Light filters: search and App in action sections"). The full filter set now appears in Beslissen, Doen and the web section lists. The iOS quick chips of helm_final.md stay, and now combine.

## Decisions

| Question | Decision | Rejected |
| --- | --- | --- |
| Placement | **A:** a Filter button next to search opens a popover (web) or a page sheet (iOS). Active filters show below as chips with × and "Wis alles". On iOS, the quick chips (Alles · Blokkeert · each kind) stay in the list and combine. | Always-visible filter bar; filters behind the search field only |
| Counts | **A:** every count inside Helm follows the filters and the search: the header ("X van Y wachten op jou · gefilterd"), the wait groups, the option counts in the panel, the sidebar count (web), the tab badge (iOS) and an item's "n van m" with K/J (web). A filtered sidebar count shows a filter icon and no accent fill. The app icon badge and the Live Activity keep counting everything. | Counts that ignore filters; filters that also hide items from the app badge |
| Scope | **A:** each list keeps its own filters: Beslissen and Doen on both apps, and every section list on both apps. Since APP-1976 the iOS section pages have search and the full filter sheet (Soort hides itself), and Nieuw and Triaged show the same search and filters above their own Twijfel/Alles controls, which count what the filters leave. | One filter set for the whole app |
| Persistence | **A:** filters persist per account and device (localStorage on web, SecureStore on iOS, key `helm.filters.v1.<user>.<list>`), so another account on the same device never sees them. Search lasts only while the app is open. | Persisting search too; filters per session only |

## Filters

Groups combine with AND. Values inside a group combine with OR.

| Group | NL / EN | Values | Rule |
| --- | --- | --- | --- |
| Kind | Soort / Kind | each section that occurs | the item's section |
| Blocks work | Blokkeert werk / Blocks work | Ja, Nee | `blocksWork` |
| Time | Tijd / Time | Snel ≤ 5 min, Langer | from `estimateMinutes`; an item without an estimate matches neither |
| Waiting | Wacht / Waiting | > 1 dag, > 1 week | age since `createdAt` |
| Source | Bron / Source | each agent or connection that occurs | MCP client name, or the provider of a pulled issue |
| App | App | each app that occurs | the item's app |
| Search | — | free text | title, ID, question, summary and details; case-insensitive |

Kind is only shown when the list has more than one kind or one is chosen. Blocks work and Time are only shown when some row blocks work or has an estimate, or a value is chosen: pulled issues in Nieuw and Triaged have neither (APP-1976). A saved value that no longer occurs still shows, with 0, so it can be removed.

## States

- **P1 filtered list:** header "X van Y wachten op jou · … · gefilterd", chips under the search field.
- **P2 panel or sheet:** checkbox rows (Soort, Bron, App) and segmented controls (Blokkeert werk, Tijd, Wacht), each option with the count it would give. Changes apply at once. On web, Esc closes the panel and focus returns to the button; the footer says the result count (aria-live). The iOS sheet has "Wis alles" | Filters | "Klaar", and "Toon n items" at the bottom.
- **P3 nothing matches:** filter icon, "Niets past bij deze filters", "Je filters en zoekopdracht verbergen {n} items.", and a "Wis filters" button that clears filters and search.

## Keyboard

`F` opens the filter panel on web, wherever the list shows it. While the panel is open it owns the keyboard: the list and item shortcuts pause, and tabbing out closes it.

## Code

- Logic and tests: [packages/core/src/filters.ts](../../packages/core/src/filters.ts).
- Web: [src/features/inbox/Filters.tsx](../../src/features/inbox/Filters.tsx) and [filter-store.ts](../../src/features/inbox/filter-store.ts).
- iOS: [apps/mobile/src/features/now/inbox/](../../apps/mobile/src/features/now/inbox/) (`filter-sheet`, `quick-chips`, `filtered-empty`, `filter-store`), used by the section page too.
- Nieuw and Triaged: [src/features/triage/TriagedTable.tsx](../../src/features/triage/TriagedTable.tsx) on web, [section-screen.tsx](../../apps/mobile/src/features/sections/section/section-screen.tsx) on iOS.
- Copy: the `inboxFilters` area of [packages/core/src/messages/inbox.ts](../../packages/core/src/messages/inbox.ts).
