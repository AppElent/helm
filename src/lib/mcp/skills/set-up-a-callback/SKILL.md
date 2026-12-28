---
name: set-up-a-callback
description: Use when you post a Helm item and want to be woken when it is answered, instead of polling. Covers callback URLs, what Helm sends, and checking deliveries.
metadata:
  version: "4"
  access: write
---

# Set up a callback

1. You need an https URL that wakes you, such as your agent platform's
   webhook. Helm refuses http, localhost and private addresses.
2. Pass it in `post_item` as `callback.url`. When the user saved a callback
   connection in Helm (signed with their secret), pass its
   id as `callback.connectionId` instead. Take the id from `show_connections`
   (a connection of kind callback, status active); do not guess it.
3. Once answered, Helm POSTs JSON to it:
   `{"type": "helm.item.answered", "itemId": "…", "answerId": "…", "answeredAt": "…"}`.
   If the user withdraws an automatic answer with Decide later, Helm sends
   `{"type":"helm.item.reversed","itemId":"…","answerId":"…","reversedAt":"…"}`.
   A callback connection that a Helm route sent the answer to gets the same
   event, even when the route changed since, and even if the answer itself
   never arrived. Helm may send an event twice after a timeout.
   Stop acting on that answer. There is no replacement or note. Deduplicate
   by event type and answer ID, and read the current item before acting.
   A callback connection signs it with Standard Webhooks headers
   (`webhook-id`, `webhook-timestamp`, `webhook-signature`); check the
   signature with the user's secret before you trust it.
4. The body never carries the answer. Call `get_item` with the `itemId` and
   follow the process-answers skill.
5. Check that it arrived: `get_item` lists the answer's deliveries with their
   state. A failed callback is retried a few times and then shown to the user
   in Helm.

## Rules

- Never put a secret or token in the URL; Helm stores it with the item.
- One callback per item. To change it, post again with a new `dedupeKey`
  only when the item itself changes; otherwise keep the first.
- A callback only says "look now". Without one, `list_answers` still finds
  every answer.
