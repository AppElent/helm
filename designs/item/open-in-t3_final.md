# Open in T3: final design companion

On 16 Dec 2026 Eric proposed a plain link instead of the webhook (APP-1208): `t3code://new?repo=AppElent/workouts&prompt={{prompt}}`. This replaces the states in [prepare-in-t3_final.md](prepare-in-t3_final.md). The card keeps its place, size, icon tile and tokens from there (choice 1A).

## Behaviour

- The card shows only on an open `hands` item. It has one state: nothing to prepare, connect or wait for.
- "Open in T3" opens `t3code://new` with the repository of the item's app and the standard prompt. T3 opens a new thread in that project with the prompt filled in. Nothing is sent until Eric sends it.
- Each tap opens a new draft. Helm does not know which thread came of it, so no thread is added to Links.
- "Kopieer prompt" is the way out when T3 is not installed. iOS also says so; a browser cannot tell.
- Web shortcut: `T` follows the link.

## Copy

| Key | NL | EN |
| --- | --- | --- |
| `t3.title` | Samen afmaken in T3 | Work it through in T3 |
| `t3.body` | Opent een nieuwe thread met de prompt ingevuld. Start pas als jij verstuurt. | Opens a new thread with the prompt filled in. It starts only when you send. |
| `t3.open` | Open in T3 | Open in T3 |
| `t3.copy` / `t3.copied` | Kopieer prompt / Gekopieerd | Copy prompt / Copied |
| `t3.copyFailed` | Kopiëren lukte niet. Probeer het opnieuw. | Copying did not work. Try again. |
| `t3.failed` (iOS) | T3 ging niet open. Kopieer de prompt en plak hem in een nieuwe thread. | T3 did not open. Copy the prompt and paste it in a new thread. |

The prompt and the app-to-repository list live in [packages/core/src/t3-link.ts](../../packages/core/src/t3-link.ts).
