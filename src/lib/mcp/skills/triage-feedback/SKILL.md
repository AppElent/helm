---
name: triage-feedback
description: Use when you have user feedback, bug reports or errors (from Sentry, a form, an app store or chat) that need the user's judgement. Covers turning each into one clear Helm item, or none.
metadata:
  version: "1"
  access: write
---

# Triage feedback

1. Call `get_profile` once. Write items in its `locale`.
2. Call `list_open_items` with `section: "feedback"` and `section: "triaged"`
   first, so you do not post what is already waiting.
3. For each piece of feedback, decide:
   - Clear bug with an obvious fix: fix it or file the issue yourself. No
     item.
   - Duplicate of an open item: `update_item` that item only when the new
     report adds something (more users, a new repro).
   - Needs the user's judgement (is this wanted, how urgent, which way):
     post one `feedback` item.
   - You are unsure what it is: post a `triage` item and put your doubt in
     `uncertainty`; it shows under Triaged.
4. A `feedback` or `triage` item has:
   - `dedupeKey`: the source and its id, such as `sentry:HELM-42`.
   - `title`: what the user would call the problem.
   - `question` and `options` (such as fix now, plan it, won't fix), each
     with its `consequence`, and your `recommended` one.
   - `why`: why this needs the user.
   - `details`: the feedback quoted, how many users, and your evidence.
   - `refs`: the error or issue (`error` or `issue` ref) with its URL.
5. Stop there. Answers arrive like any other; see process-answers.

## Rules

- One item per problem, however many reports. Never post personal data from
  feedback (emails, names) unless the user needs it to decide.
- When the user already settled it elsewhere, `resolve_item` with
  `answeredElsewhere` or `obsolete`.
