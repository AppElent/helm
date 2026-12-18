# Plan and permission cards: final design companion

Approved by Eric on 18 Dec 2026 (APP-1170): "Akkoord", choices 1A, 2A and 3A as recommended, together with the data model in [APP-1170-data-model.md](APP-1170-data-model.md). Build from this file. The deciding round is [plan-permission_round1.html](plan-permission_round1.html), also at [claude.ai](https://claude.ai/artifact/5GYovDe3XWjqm3g97rtjgG).

The Helm plugin for Claude Code ([plugins/claude-code](../../plugins/claude-code/README.md)) asks a plan review or a permission prompt in Helm as well as in the terminal. Whoever answers first counts. This extends the item detail in [helm_final.md](../helm_final.md#item-detail-w1-right-w2-right-p2-p3); everything not named here stays as that companion says.

## Decisions

| Question | Decision | Rejected |
| --- | --- | --- |
| When a prompt goes to Helm | **1A:** after 20 seconds without an answer in the terminal (`delaySeconds`, plugin setting). | B: at once. |
| Confirming "Toestaan" | **2A:** an ordinary answer with the 5 s undo, only in the Helm app (`APP_ONLY_KINDS`). No Face ID, no recent sign-in. | B: Face ID or a recent sign-in. |
| A long command or plan | **3A:** always shown in full, above the answer. Over 20,000 characters the plugin posts nothing and prints one terminal line. | B: collapsed after 12 lines. |

## Where and when

- Both kinds land in Keuzes (section `choice`), `blocksWork`, no recommended option, so no list offers a one-tap answer. Chips: "plan" (ClipboardList) and "toestemming" (SquareTerminal).
- Helm writes title, question, why and options in the owner's language. The agent sends only the body, the tool and the folder.
- Permission: 0 Toestaan, 1 Weigeren. A note with Weigeren is the reason Claude gets.
- Plan: 0 Akkoord, 1 Pas aan, 2 Vraag terug. Options 1 and 2 stay disabled until there is a note; the server refuses them without one (`noteRequired`).
- Detail order: chip, title, question (only while open), the command card or the plan, then the note and the answer. Links and the details disclosure are hidden.
- The command card: tool header with a copy button, the full command in mono, a "Map: {folder}" footer.
- The plan renders as Markdown, headings normalized to `##` and `###`.
- Answered in the terminal: a callout "Al beantwoord in de terminal" with the time. A plan approved in Helm: an ok callout "Akkoord op {date} om {time}, in Helm." (not "Claude is begonnen": the terminal may have answered first, or the session ended)
- In another chat app (MCP `show_item`): a lock callout "Toestemming geef je in de Helm-app."

## Build deviations

- **`post_prompt`, not `post_item`.** The plugin posts through a dedicated MCP tool, `post_prompt` (Convex `prompts.post`). Helm builds the title, question, options and summary itself, so an agent cannot word a prompt to mislead. `post_item`, `update_item` and delegation refuse both kinds.
- **Terminal detection.** A terminal "Yes" does not abort the plugin's permission hook in Claude Code 2.1.348; only the tool call running on shows it. The plugin wraps `tool.call` to match a prompt to its call, and treats the call's `tool.run` (it was allowed and starts) or its end as the terminal's answer. A prompt it cannot match to one waiting call stays in the terminal only. A Helm answer that lands after the terminal's is acked `failed` ("The terminal answered first."). A terminal "No" aborts the hook, and Claude Code then refuses the hook's own calls, so the plugin resolves the item half a second later from a timer. Either way the item ends as `answeredElsewhere`.
- **Mobile** lists only open items, so a prompt resolved in the terminal shows the generic "not found" on iOS. Leftover work.
