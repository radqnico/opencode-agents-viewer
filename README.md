# subagent.vision

A TUI-only OpenCode plugin that adds a live view of the **running subagents in the current project** to the sidebar.

The sidebar space is divided into equal-height horizontal bands: one agent fills it, three agents each get a third. Each band has its own sticky-bottom output scroll, so text and tool calls follow live as they stream. The full history is kept — nothing is truncated when a new thinking step starts — and the viewport simply shows as many lines as the band can fit; older lines stay in that band's scrollback. Bands shrink only to a readable minimum; beyond that the stack scrolls.

```text
  ⌁ LIVE SUBAGENTS · 2
  ● planner  1m04s
    “Plan M0-T001 RNG parity”
    › bash npm test
    ✓ edit src/Random.java
    Verified the oracle against the plan.
    ▍
  ● scolder  12s
    “Gate 1 rule on M0-T001 plan”
    ⋯ thinking…
    ▍
```

- `●` agent id, elapsed time, and session title.
- `·` / `◐` / `✓` / `✗` for tool calls in streaming, running, completed, and error states, with one key argument instead of raw JSON.
- `▍` marks a stream that is still writing.
- Reasoning is collapsed to a `⋯ thinking…` placeholder; only text that the agent actually emits is shown.
- Only child sessions of the active session's project are listed; idle sessions are not shown.

## Install

Add it to the `plugins` array in `~/.config/opencode/cli.json`:

```jsonc
{
  "plugins": [
    {
      "package": "github:radqnico/opencode-agents-viewer",
      "options": { "tools": true, "reasoning": true, "title": true }
    }
  ]
}
```

OpenCode fetches the package from GitHub and applies the config changes live; run `/reload` if you want to force a full reload.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `tools` | `true` | Show compact one-line tool summaries. |
| `reasoning` | `true` | Show the last three reasoning lines as `◇` text. |
| `title` | `true` | Show the subagent title above its output. |

## Toggle

The **Toggle live subagent vision** command is in the command palette, and is also available as `/subagent-vision` (alias `/subagents`). It hides or shows the sidebar section for the current TUI session.

Click a subagent name (the `● agent ↗` line) to open that session in the main view. With tabs enabled it focuses/opens the tab; otherwise it navigates the main pane directly. A pointer cursor appears on hover.

## Develop

```sh
npm install
npm run typecheck
npm test
```

The TUI part lives in `src/tui.tsx`; data shaping and the live tail builder are pure functions in `src/vision.ts`.
