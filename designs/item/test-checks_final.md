# Test rounds · APP-1405

Eric chose **Elke test bevestigen** on [25 December](https://helm.appelent.nl/i/js72xsyw30vc36akq6pv766cpx8ms88b). Use option A of the [data model](APP-1405-data-model.md). [First study](test-checks_round1.html) · [selected flow](test-checks_final.html).

- The empty round starts with neither answer selected. Alles ok / All OK in detail fills every row for review. The inbox shortcut commits through the normal undo queue. A problem or an unfinished draft needs detail.
- Each check has Ok / OK and Probleem / Problem. Keep Opmerking (optioneel) / Comment (optional) visible for either outcome. This saves an extra disclosure tap compared with the study. A separate note still applies to the whole item.
- Show the answered count and enable Verstuur ronde / Send round only with all rows complete and comments within the combined 4,000-character limit. The queue retains drafts during navigation, undo and retry for the current session. On a refreshed item, restore only checks with the same id, scenario and expected result.
- Beantwoord / Answered shows the stored text, result and comment for each check. A legacy response has only the overall choice and optional note.
- The API accepts 1–50 checks, ids up to 80 characters and scenario and expected text up to 1,000 characters each. The combined fallback must fit the normal details limit. Updates replace the list. The client submits results in list order and the server validates ids and the overall choice against those results.
