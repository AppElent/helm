---
type: standard
kind: pattern
description: Read when reviewing a change or pull request, or when briefing an independent reviewer.
version: 1.0.0
applies_to: [all]
---

# Review

The shared rubric for an independent review of a change. The reviewer did not write it and reports findings; the author fixes them.

## Rules

- **Brief.** Give the reviewer the issue and its acceptance criteria, the base and head SHA, the diff command (`git diff <base>...<head>`), and this standard. Leave out your own verdict, so the review is not anchored on it.
- **Scope against the criteria.** Check each acceptance criterion: met, partial, or missing, and quote the criterion. Report behaviour the issue did not ask for as scope creep. A criterion the author changed or dropped needs the reason in the pull request.
- **Weakened checks.** Report every test, assertion, lint rule, type flag, coverage threshold, hook or CI step that the diff removes, skips or loosens, and every snapshot updated without a reason. A weakened check is a blocker unless the issue asks for it; the [weakened-checks](agent-permissions/weakened-checks.md) workflow catches part of this, not all of it. Check that new behaviour and its failure paths have tests.
- **Irreversible effects.** Name each effect a revert does not undo: schema changes and migrations, writes to or deletes of production data, deploy and CI configuration, auth, access and permissions, secrets and environment variables, store releases, and anything that costs money. For each, the pull request states the way back or why there is none.
- **Standards.** Check the diff against `CODING_STANDARDS.md`, the standards its task table links for the touched areas, and `DESIGN_SYSTEM.md` for UI. Cite the file and rule for each violation.
- **Findings.** List findings most severe first. Each names the file and line, what goes wrong, and a concrete input or state that shows it. Mark each one blocker, should-fix or nit. Skip what tooling already enforces, and keep style preferences out unless a standard states them.

## Verify

- The review report covers the four checks above (scope, weakened checks, irreversible effects, standards), each with findings or "none".
