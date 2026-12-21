# Helm for Claude Code

Claude Code's plan reviews and permission prompts also go to your Helm inbox,
so you can answer them away from the terminal. Whoever answers first counts:
the terminal or Helm. Design: [plan-permission_final.md](../../designs/item/plan-permission_final.md) (APP-1170).

## Install

In a Claude Code terminal session:

```
/plugin install helm --marketplace AppElent/helm
```

Answer `y` to add the marketplace and pick a scope (the user scope covers every
session). Then run `/mcp`, choose `plugin:helm:helm` and sign in to Helm. The
repository is private: your GitHub sign-in must reach it.

For a single factory session, without installing:

```
claude --plugin-dir <helm checkout>/plugins/claude-code
```

## What it does

- **Plan review** (`ExitPlanMode`): after 20 seconds a plan card appears in Helm
  with Akkoord, Pas aan and Vraag terug. The last two send your note to Claude.
- **Permission** (every other tool that asks): a permission card with the
  command, Toestaan and Weigeren. A note with Weigeren is the reason Claude gets.
- The terminal keeps its prompt. When it answers first, Helm's card closes as
  "Al beantwoord in de terminal".
- When the session ends, its open cards close. A card whose session was killed,
  or whose plugin reloaded mid-prompt, closes on its own 24 to 25 hours after it
  was asked (Helm's hourly sweep). The terminal keeps its prompt either way.
- When Helm cannot be reached, the prompt stays in the terminal with one line
  saying so. A prompt over 20,000 characters stays in the terminal too.
- `AskUserQuestion` and Helm's own tools never go to Helm.
- At session start Claude is told to ask through Helm when you may be away.

Helm stores the command or plan you are asked about. A secret typed into a
command is stored in Helm with it.

## Settings

| Option | Default | Meaning |
| --- | --- | --- |
| `delaySeconds` | 20 | Seconds a prompt waits in the terminal before Helm is asked too. 0 asks at once. |
| `server` | `helm` | The MCP server to ask through: the plugin's own, or a name `/mcp` lists. |

## Develop

`pnpm vitest run --project core plugins` tests the pure logic in
`hooks/core.ts`. `claude plugin validate plugins/claude-code` checks the
manifest and the hooks module.
