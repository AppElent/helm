# Cleanup per callback in Connections: design companion

APP-2173, 25 Dec 2026. Owner's design under RUNBOOK § Decisions (no choice for Eric: one control, reversible). Visual reference: [cleanup_final.html](cleanup_final.html).

Until now `HELM_CLEANUP_OPERATOR`, a deployment-wide environment variable, named which connected app may clean up after other agents on which callback (APP-1712, APP-1738). Only the person running the deployment could set it. Now every user sets it on their own callbacks, in Instellingen › Verbindingen (W5 on web, V1 on iOS).

## Decisions

| Question | Decision | Rejected |
| --- | --- | --- |
| Where it is stored | `connections.cleanupAgents` on the user's own callback row: `{ clientId, name }[]`, at most 20. | A separate table keyed by owner and callback: more joins for a short list that belongs to the callback. |
| The control | Under each active callback, a "Mag opruimen" block with one switch per connected agent. Web: rows under a dashed rule in the callback row. iOS: indented rows under the callback, like the former T3-start row (APP-1209). | One picker per agent ("Ruimt op bij: …"): the grant belongs to the callback. |
| Which agents | The agents that posted recently (at most 100 posts and 1 MiB per status, like the bounded "Namens jou" picker), plus any already allowed. The mutation checks exactly that list, which loads in its own query (`connections.cleanupAgents`) so Verbindingen never waits on or fails with it. | Free text client ids. |
| Who can change it | Only the Helm app (web and iOS session), never an agent over MCP. | — |
| Old variable | Read as a deprecated fallback for a callback whose switches were never changed; its pairs show as switches that are on. The first change copies them onto the callback, then only the callback's list counts (a switch turned off stays off). Removed once every deployment's grants are moved (follow-up issue; done in APP-2232: a migration first gave every callback without a list its own, with the pairs on active callbacks and an empty list otherwise). | Removing it in the same deploy: the factory tick would lose cleanup mid-rollout. |
| Two agents with the same name | The switch adds the client id: "Claude (client id)". The label wraps, never truncates, so ids that differ at the end stay visible. | Always showing client ids: long and noisy. |

## States

| State | Web | iOS |
| --- | --- | --- |
| No agents | No block | No rows |
| Revoked callback | No block (cleanup counts only on an active callback) | No rows |
| Saving | Switch pending, ignores taps | Switch moves at once, disabled until saved |
| Failed | Switch springs back, toast "Opslaan lukte niet." | Switch springs back, alert |

Strings live in `packages/core/src/messages.ts`, Dutch and English. Result: [cleanup/](cleanup/) (web, from the demo data).
