# mrc-board — Project Task & Bug Board

A local kanban board that lives **inside your project** at `.opencode/mrc-board/board.db`.
View it in VS Code / MRCode (movable editor tab) or in your browser, and let AI agents
(`mrc-agent` / OpenCode) read and change it through MCP.

![mrc-board kanban board](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/board-view-light.png)

## Screenshots

### Board view (light)

![mrc-board board view in light theme](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/board-view-light.png)

### Board view (dark)

![mrc-board board view in dark theme](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/board-view-dark.png)

### Card details

![mrc-board card detail modal with labels, checklist, due date, priority and comments](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/card-detail.png)

### Search and filters

![mrc-board search and active filters](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/search-filter.png)

### Archive drawer

![mrc-board archive drawer with restore and delete actions](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/archive-drawer.png)

### Card templates

![mrc-board card templates popover](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/card-templates.png)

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
3. The activity-bar **mrc-board** icon opens the board in a movable editor tab in both MRCode and
   VS Code (instead of a sidebar split view); the command **“mrc-board: Open Board in Editor Tab”**
   opens the same board in a tab, and **“Open Board in Browser”** opens it in your browser. The
   server URL is also clickable in the status bar. Agent changes show up in an open board within a few seconds.
4. Every card gets a stable short ID (`C-1`, `C-2`, …) shown on the card and in its detail modal
   with a one-click copy button; search, HTTP API and MCP tools accept the short ID or the UUID.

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

## Development

From `extensions/board`:

```bash
npm install
npm run build            # builds the Next.js standalone board app
cd extensions/mrc-board
npm install
npm run typecheck
npm run build            # bundles dist/extension.js, server/ and mcp/
npm run package          # -> mrc-board-<version>.vsix
```

Publishing uses the same VSIX with `vsce publish --no-dependencies` (requires a Marketplace PAT).
