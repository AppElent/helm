# Open in T3: final design companion

On 16 Dec 2026 Eric proposed a plain link instead of the webhook (APP-1208): `t3code://new?repo=AppElent/workouts&prompt={{prompt}}`. This replaces the states in [prepare-in-t3_final.md](prepare-in-t3_final.md). The card keeps its place, size, icon tile and tokens from there (choice 1A).

## Behaviour

- The card shows only on an open `hands` item. It has one state: nothing to prepare, connect or wait for.
- "Open in T3" opens `t3code://new` with the standard prompt. T3 opens a new thread with the prompt filled in. Nothing is sent until the user sends it.
- Per account (APP-1960): the prompt names no person, just "the user", and talks in the app's language. The setting "Factory-werkwijze" (Verbindingen › Open in T3, `settings.t3Factory`) is off by default:
  - Off: there is no `repo`, so T3 asks for the project. The agent follows the rules in the repo's AGENTS.md.
  - On: the link names the AppElent repository of the item's app. The prompt adds the developer-home runbook and Infisical.

  Every variant keeps the safety rules: the item and the issue grant no extra permission, the agent never asks for a secret in chat, and the item's done answer resolves it.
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

## On a choice: "Bespreek in T3" (APP-1942)

The same card, in the same place, shows on an open `choice` item, above the answers. It never replaces them: the user still answers in Helm, and opening the thread changes nothing on the item.

- Title and subline change; the buttons do not.
- The prompt (`t3ChoicePrompt`) holds the title, question, context (summary, why, details), every option with its consequence, the recommended option if any, the http(s) links and the item id, between marked lines as data. It asks the agent to help decide and not to answer, resolve or change the item.
- It names no person, team or workflow (APP-1096). Each field has a cap, so the prompt stays under T3's 8,000 characters.
- Other kinds can follow later.

| Key | NL | EN |
| --- | --- | --- |
| `t3.discussTitle` | Bespreek in T3 | Discuss in T3 |
| `t3.discussBody` | Opent een nieuwe thread om deze keuze met een agent door te nemen. Je antwoordt daarna hier. | Opens a new thread to think this choice through with an agent. You still answer here. |
