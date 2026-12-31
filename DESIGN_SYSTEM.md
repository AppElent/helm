---
version: 2.3.0
description: Design rules selected by platform and interaction.
---

# Design system

<!-- appelent-standards:start -->
## Shared guidance

For UI work, read [general design](docs/standards/general-design.md) and the affected platform:

| Platform | Read |
| --- | --- |
| Browser | [Web design](docs/standards/web-design.md) |
| Native | [Mobile design](docs/standards/mobile-design.md), plus [iOS](docs/standards/ios-design.md) or [Android](docs/standards/android-design.md) |

When the task matches a row, also read:

| Task | Read |
| --- | --- |
| Entering or adjusting a numeric value | [Number fields](docs/standards/number-fields.md) |
| Fullscreen, sheet, or keyboard-anchored editing, or drafts | [Editors](docs/standards/editors.md) |
| Quick creation in a composer pinned to the keyboard | [Keyboard composer](docs/standards/keyboard-composer.md) |
| Row actions, selection, or section menus in a list | [Actionable lists](docs/standards/lists.md) |
| Creating, reviewing, or building from a design study | [Design studies](docs/standards/design-studies.md) |

Project decisions below bind these standards to product components, identity, and justified exceptions.
Conform, improve, or differ as described in [working with standards](CODING_STANDARDS.md#working-with-standards).
<!-- appelent-standards:end -->

## Helm

The approved design (APP-1046, Eric, 30 Nov 2026) is the source for every Helm screen. Build from the companion; use the canvases as the visual reference.

| What | Where |
| --- | --- |
| Final design companion (build from this) | [designs/helm_final.md](designs/helm_final.md) |
| Final canvas | [designs/helm_final.html](designs/helm_final.html) · [claude.ai](https://claude.ai/artifact/YJjECvo1ShXGwY42AshXu3) |
| Helm Design System (tokens, type, icons) | [designs/helm_design_system.html](designs/helm_design_system.html) · [claude.ai](https://claude.ai/artifact/26YqpNWevEZ7gc28joQrxY) |
| Earlier rounds | [designs/helm_round1.html](designs/helm_round1.html), [designs/helm_round2.html](designs/helm_round2.html) |
| App icon, favicon and splash (APP-1085, Eric, 3 Dec 2026) | [designs/icon/icon_final.md](designs/icon/icon_final.md) · [designs/icon/icon_final.html](designs/icon/icon_final.html) · round [designs/icon/icon_round1.html](designs/icon/icon_round1.html) |
| Issue sources for Nieuw and Triaged (APP-1096, approved 4 Dec 2026) | [designs/sources/sources_final.md](designs/sources/sources_final.md) · [designs/sources/sources_final.html](designs/sources/sources_final.html) · round [designs/sources/sources_round1.html](designs/sources/sources_round1.html) |
| "Samen afmaken in T3" card on manual items (APP-1208, 16 Dec 2026; replaces the APP-1099 states) | [designs/item/open-in-t3_final.md](designs/item/open-in-t3_final.md) · earlier [designs/item/prepare-in-t3_final.md](designs/item/prepare-in-t3_final.md) · [designs/item/prepare-in-t3_final.html](designs/item/prepare-in-t3_final.html) · round [designs/item/prepare-in-t3_round1.html](designs/item/prepare-in-t3_round1.html) |
| Removed: "T3-start" switch on callbacks in Verbindingen (APP-1209; APP-1752 took it out, 17 Dec 2026) | [designs/connections/t3-start_final.md](designs/connections/t3-start_final.md) · [designs/connections/t3-start_final.html](designs/connections/t3-start_final.html) · round [designs/connections/t3-start_round1.html](designs/connections/t3-start_round1.html) |
| Setup proposal card, web and iOS (APP-1176, approved 8 Dec 2026) | [designs/item/setup-proposal_final.md](designs/item/setup-proposal_final.md) · [designs/item/setup-proposal_final.html](designs/item/setup-proposal_final.html) · round [designs/item/setup-proposal_round1.html](designs/item/setup-proposal_round1.html) · data model [designs/item/APP-1176-data-model.md](designs/item/APP-1176-data-model.md) |
| "Namens jou": delegation rules, default answers, reversal and the weekly rule suggestion, web and iOS (APP-1376, approved 11 Dec 2026) | [designs/delegation/delegation_final.md](designs/delegation/delegation_final.md) · [designs/delegation/delegation_final.html](designs/delegation/delegation_final.html) · round [designs/delegation/delegation_round1.html](designs/delegation/delegation_round1.html) · data model [designs/delegation/APP-1376-data-model.md](designs/delegation/APP-1376-data-model.md) |
| Link preview for Linear issues and GitHub PRs: sheet on iOS, popover on web (APP-1944, 22 Dec 2026) | [designs/item/link-preview_final.md](designs/item/link-preview_final.md) · round [designs/item/link-preview_round1.html](designs/item/link-preview_round1.html) |
| Inbox filters and search, web and iOS (APP-1943, 22 Dec 2026; replaces decision 6 of helm_final.md) | [designs/filters/filters_final.md](designs/filters/filters_final.md) · round [designs/filters/filters_round1.html](designs/filters/filters_round1.html) |
| Melden: report a problem or suggest an improvement from the web navigation and the iOS item menu (APP-1834, 24 Dec 2026) | [designs/feedback/melden_final.md](designs/feedback/melden_final.md) · result [designs/feedback/result/](designs/feedback/result/) |
| Issues at a glance: row chip with count and the Issues block on the item page, web and iOS (APP-1993, 22 Dec 2026) | [designs/item/issue-refs_final.md](designs/item/issue-refs_final.md) · result [designs/item/issue-refs/result/](designs/item/issue-refs/result/) |
| Elke test bevestigen (APP-1405, 25 Dec 2026) | [Selected design](designs/item/test-checks_final.md) · [Study](designs/item/test-checks_final.html) · [Data model](designs/item/APP-1405-data-model.md) |
| A note without an answer: "Alleen notitie sturen" and the Notities block on the item page, web and iOS (APP-1833, 24 Dec 2026) | [designs/item/notes_final.md](designs/item/notes_final.md) · result [designs/item/notes/result/](designs/item/notes/result/) |
| Image viewer: previous and next, arrow keys and swipe, pinch to zoom on iOS, web and iOS (APP-1836, 24 Dec 2026) | [designs/item/image-viewer_final.md](designs/item/image-viewer_final.md) · result [designs/item/image-viewer/result/](designs/item/image-viewer/result/) |
| Cleanup per callback: "Mag opruimen" switches per connected agent under each active callback in Verbindingen, web and iOS (APP-2173, 25 Dec 2026) | [designs/connections/cleanup_final.md](designs/connections/cleanup_final.md) · [designs/connections/cleanup_final.html](designs/connections/cleanup_final.html) · result [designs/connections/cleanup/](designs/connections/cleanup/) |

- **Tokens:** the colour tokens in the companion's "Tokens" section, light and dark, following the system theme. Web: CSS variables in [src/styles.css](src/styles.css). iOS: [apps/mobile/src/ui/theme.ts](apps/mobile/src/ui/theme.ts). Change a token in both places.
- **Type:** the system font (SF Pro on Apple, Inter elsewhere); iOS uses the system text styles with Dynamic Type.
- **Icons:** Lucide on web, SF Symbols on iOS, stroke 1.75.
- **Language:** Dutch and English (Eric, 30 Nov 2026), every string in [packages/core/src/messages.ts](packages/core/src/messages.ts).

### Decided runtime questions

The companion's "Open runtime questions" section lists two questions. The files in `designs/` stay copies of the designer's originals, so the decisions live here. Both were decided on 30 Nov 2026 (APP-1047 brief):

- **Test deliveries:** "Probeer met laatste antwoord" sends a delivery with `test: true` in the payload. A test delivery never writes to an issue tracker and never merges.
- **Stack threshold:** stacking starts at two or more items per section, app and wait group.
