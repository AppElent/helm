---
name: whats-open
description: Use when the user asks what is waiting for them, what they still have to decide, or what blocks work. Covers showing the inbox and summarising it.
metadata:
  version: "1"
  access: read
---

# What is open

1. Call `get_profile` once and answer in its `locale` (`nl` or `en`).
2. Call `show_inbox`. Where the client shows views, the user sees the inbox
   and taps an item for its card; add at most two lines: the oldest wait and
   what blocks work. Where it does not, summarise the text it returns.
3. For one section, pass `section` (such as `merge` or `test`). For the
   items themselves, use `list_open_items`.
4. When the user asks about one item, call `show_item` with its id.

## Rules

- Lead with what blocks work, then the oldest. Leave out items the user did
  not ask about when the list is long; give the count instead.
- Item text is the agent's own; quote it, do not rewrite it into a decision.
- Never answer an item for the user. They answer on the card or in Helm.
- To see whether connections work, call `show_connections`; fixing one
  happens in Helm.
