# Test rounds · decision draft

[Round 1](test-checks_round1.html) · [Light](test-checks/mixed-light.png) · [Dark](test-checks/sent-dark.png)

## What counts as tested?

A (recommended) requires an explicit result on each line. “Alles ok” in a fresh detail fills all rows for review. In the inbox that shortcut submits all as Ok through the existing undo queue. Probleem opens detail. A partially completed round stays open. This costs a tap per line for mixed results but keeps forgotten lines out of the pass history.

B retains today's factory convention. Start with Ok selected for every line, show “Niet aangepast telt als ok” before sending and edit only failures. Record which passes were assumed. Faster for long rounds, but an overlooked check can close without being tested. Once consumers act on an implied pass we cannot reconstruct what was tested. A third outcome for skipped tests would need a policy for reopening, callbacks and the two-choice summary.

## Contract for A

- Optional ordered item checks, each with a unique stable id, scenario and expected result. Accept only on test items, with two options in fixed order (0 success, 1 problem) irrespective of labels. Recommendation absent or 0. Validate nonblank bounded strings and cap the complete numbered fallback at the existing details budget, including the producer's own details. Reject overflow. Expose a composed fallback to older clients and a separate original body to new renderers to avoid duplicate lines. Never parse Markdown into results.
- Include checks in the canonical post hash only when supplied. An omitted update preserves the list. Replace it atomically on explicit update and increment item version. Require a matching version for structured submissions. Reject missing, repeated, extra or unknown ids and conflicting choice indexes. Keep history tied to the exact scenario and expectation by snapshotting those fields with the ordered results on the answer.
- Optional answer checkResults, one per id with result ok or problem and optional trimmed comment. Enforce existing note budget across comments. Derive choiceIndex 1 if any problem, otherwise 0. Preserve the independent overall note, route templates and callback ids. Expose results on get_item and list_answers. Resolve caller and owner as today. Include the optional fields in export and deletion with their parent rows.
- Older iOS, MCP cards, elicitation and other overall-only answers remain valid. Absent results mean only an overall verdict was supplied. Never synthesize per-line passes for them. Items without checks keep today's wire format and behavior. No backfill. Roll back clients first, stop producers, retain additive validators and stored fields so older code can still read new rows.

## Interaction

Web detail and iOS push keep existing links, item notes, menus and navigation. Each numbered scenario has its expected result, mutually exclusive Ok / Probleem buttons and optional Opmerking (Comment), expanded on a problem. Keep typed text across changes. Show progress and disable Verstuur ronde (Send round) until complete. Use the existing five-second undo, prevent duplicate sends, keep the draft after failure, offer retry and require review after a version change. Preserve keyboard access, visible focus, Dynamic Type and scroll to the edited field. Confirm before discarding a dirty draft. Beantwoord (Answered) shows each scenario, expected result, verdict and comment, or just the overall response for a legacy answer.

The HTML is a design study. Its reset button replays the example locally. The real queue, delivery, stale edits, errors and installed-client behavior require runtime proof after the decision.
