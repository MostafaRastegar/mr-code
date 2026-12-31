# mrc-board — Project Task & Bug Board

A local kanban board that lives **inside your project** at `.opencode/mrc-board/board.db`.
View it in VS Code (sidebar or editor tab) or in your browser, and let AI agents
(`mrc-agent` / OpenCode) read and change it through MCP.

## What happens when you install it

1. On activation the extension starts a bundled local server on `127.0.0.1` (default port
   `47123`, next free port if taken) and creates/migrates
   `<folder>/.opencode/mrc-board/board.db` (fresh databases get a “Launch Plan 🚀” demo board).
2. It writes the MCP server + agent skill into the project so agents can use the board:
   - `mcp.servers.mrc-board` in the project's `opencode.json` / `.opencode/opencode.json`
     (runs `mrc-board-mcp.mjs` with VS Code's own Electron in Node mode — **no Node.js needed**
     on the machine, and the DB is passed via `MRC_BOARD_DB_PATH`);
   - `.opencode/skills/mrc-board/SKILL.md` (tells the agent to use the board for tasks/bugs).
   Reload the window if your agent / OpenCode is already running.
3. The activity-bar **mrc-board** view, the command **“mrc-board: Open Board in Editor Tab”** and
   **“Open Board in Browser”** all show the same board; the server URL is also clickable in the
   status bar. Agent changes show up in an open board within a few seconds.

## Commands

| Command | What it does |
|---|---|
| `mrc-board: Open Board in Editor Tab` | Full-width board in a VS Code tab |
| `mrc-board: Open Board in Browser` | Opens the board URL in your default browser |
| `mrc-board: Set up MCP & Skill for Agents` | Re-writes the project MCP entry + skill |
| `mrc-board: Restart Board Server` | Restarts the local server (applies port/network changes) |
| `mrc-board: Copy Manual MCP Setup Command` | Copies an `opencode mcp add --global …` command (for a global setup) |

## Settings

| Setting | Default | Description |
|---|---|---|
| `mrc-board.port` | `47123` | Preferred port; falls back to the next free one |
| `mrc-board.network` | `loopback` | `lan` also exposes the board on your network (no auth — trusted networks only) |
| `mrc-board.autoSetup` | `true` | Write the MCP entry + skill into the project on activation |

## Data & git

The database is a single SQLite file: `<folder>/.opencode/mrc-board/board.db` — commit it
with the project to move the board between machines (`.db-wal` / `.db-shm` are ignored).
Export/Import JSON lives in the board menu (⋯) if you prefer a snapshot file.

## Manual MCP setup (without auto-setup)

```bash
opencode mcp add --global \
  --env ELECTRON_RUN_AS_NODE=1 \
  --env MRC_BOARD_DB_PATH="/path/to/project/.opencode/mrc-board/board.db" \
  mrc-board -- "<vscode exec path>" "/path/to/extensions/mrc-board/mcp/mrc-board-mcp.mjs"
```

In **mrc-agent → Agent Center → MCP** you can also add a local server: command
`<vscode exec path> /path/to/extensions/mrc-board/mcp/mrc-board-mcp.mjs` (one argument per
space-separated token) with environment `ELECTRON_RUN_AS_NODE=1` and
`MRC_BOARD_DB_PATH=<project>/.opencode/mrc-board/board.db`.

See the repository README for the full documentation (UI, HTTP API, MCP tools).
