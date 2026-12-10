---
name: set-up-helm
description: Use when Helm should wake you or another agent through a callback, or route answers differently. You propose callbacks and routes as one item; the user approves it in the Helm app and Helm applies it.
metadata:
  version: "1"
  access: write
---

# Set up Helm

You never change the user's connections or routes yourself. You propose the
change as one item, and the user approves or rejects it in the Helm app.

1. Read what is there: `list_routes` (each route's id, match, actions and
   their connection) and `show_connections` (each connection's id, kind and
   status).
2. Build one `change`:
   - `connections`: callbacks to add, each `{ref, name, url}`. `ref` is your
     own key, such as `c1`. The URL must be https. Helm makes the signing
     secret when the user approves and shows it only to them.
   - `routes`: `{op: "add", name, match, actions}`,
     `{op: "change", routeId, …fields that change}` or
     `{op: "disable", routeId}`. An action is
     `{type, connection: {id}}`, or `{type: "callback.notify",
     connection: {ref}}` for a callback in this proposal. `actions` on a
     change replaces the route's whole list.
3. Call `propose_setup` with a stable `key`, a title, `why` and a one-line
   `summary` in the user's language (`get_profile`). Show it with
   `show_item`: the user approves in Helm, not in the chat.
4. Read the result like any answer (`get_item`, `list_answers`): `setup.state`
   is `applied` with the new connection and route ids, or `rejected`. Then
   `ack_answer`.

## Rules

- Only callbacks and routes. Helm refuses an OAuth connection (Linear,
  GitHub, Sentry), a secret, a setting, a device, or deleting or renaming a
  connection with `setupNotAllowed`: ask the user to do that in Helm.
- Never ask the user to paste a signing secret into the chat. They copy it
  from Helm into your platform themselves.
- Propose against what is there now. When a route or connection changes
  before the user approves, Helm refuses the whole change as stale; propose
  again with a new `key`.
- One proposal per goal. To change an open proposal, resolve it with
  `resolve_item` (obsolete) and propose again with a new `key`.
