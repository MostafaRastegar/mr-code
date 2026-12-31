# mrc-board — the task & bug board for your project

A tiny, joyful kanban board that lives **inside your project**:

```
<project>/.opencode/mrc-board/board.db        ← one SQLite file, commit it with git
<project>/.opencode/skills/mrc-board/SKILL.md ← agent skill (written on activation)
<project>/opencode.json (or .opencode/opencode.json) ← mcp.servers["mrc-board"]
```

You can open the board **in VS Code** (sidebar + editor tab) or **in your browser**
(`http://127.0.0.1:47123`), and **AI agents** (mrc-agent / OpenCode and any MCP client) can
read the board, add tasks & bugs, comment, tick checklists and move cards between lists
through the bundled `mrc-board` MCP server. No accounts, no cloud, no Node.js install needed
on the machine (VS Code's own Electron runs the server and the MCP).

![board](design/previews/11-board-view-phase3-light.png)

## Two ways to use it

### A. As a VS Code extension (recommended)

`extensions/mrc-board/mrc-board-0.1.0.vsix` — install it:

```bash
code --install-extension extensions/mrc-board/mrc-board-0.1.0.vsix
# or: Extensions view → … → Install from VSIX…
```

Then open any folder. On activation the extension:

1. starts its bundled board server on `127.0.0.1` (default port **47123**, next free port if
   taken) and creates/migrates `<folder>/.opencode/mrc-board/board.db`;
2. writes the **MCP server** entry for agents into the project's OpenCode config
   (`opencode.json(c)` / `.opencode/opencode.json(c)`, key `mcp.servers.mrc-board`) — the server
   is launched with VS Code's own binary in Node mode (`ELECTRON_RUN_AS_NODE=1`) and the
   project DB path (`MRC_BOARD_DB_PATH`), so nothing needs to be installed or configured;
3. writes the **agent skill** `.opencode/skills/mrc-board/SKILL.md` so the agent knows that
   “tasks & bugs” = this board;
4. shows the board at:
   - **Activity bar → mrc-board** (sidebar),
   - command **“mrc-board: Open Board in Editor Tab”** (full-width tab),
   - command **“mrc-board: Open Board in Browser”** / click the status-bar `mrc-board :47123`,
   - or open `http://127.0.0.1:47123` yourself (bookmarkable while the port is free).

If **mrc-agent / OpenCode** is already running, reload its window (or VS Code) once so the new
MCP server + skill are picked up. In a fresh agent session you will see the `mrc-board` tools
(`list_boards`, `get_board`, `create_card`, `move_card`, …) and you can simply say:

> «این باگ رو به برد اضافه کن: صفحه ورود کرش میکنه» · «دارم روی تسک X کار میکنم» · «چی عقب‌افتاده دارم؟»

Agent-made changes show up in an open board within ~4 seconds (no reload needed).

**Extension commands**

| Command | What it does |
|---|---|
| `mrc-board: Open Board in Editor Tab` | Full-width board in a VS Code tab |
| `mrc-board: Open Board in Browser` | Opens `http://127.0.0.1:<port>` in your default browser |
| `mrc-board: Set up MCP & Skill for Agents` | Re-writes the project MCP entry + skill (idempotent) |
| `mrc-board: Restart Board Server` | Restarts the server (applies port / network changes) |
| `mrc-board: Copy Manual MCP Setup Command` | Copies an `opencode mcp add --global …` command |

**Extension settings**

| Setting | Default | Description |
|---|---|---|
| `mrc-board.port` | `47123` | Preferred port (falls back to the next free port) |
| `mrc-board.network` | `loopback` | `lan` also exposes the board to your network — the board has **no login**, use only on trusted networks |
| `mrc-board.autoSetup` | `true` | Write MCP entry + skill into the project on activation |

**Manual MCP setup (if auto-setup is off or you want a global entry)**

```bash
# per project (what the extension does for you)
opencode mcp add --env ELECTRON_RUN_AS_NODE=1 \
  --env MRC_BOARD_DB_PATH="$PWD/.opencode/mrc-board/board.db" \
  mrc-board -- "<vscode exec path>" "<extension>/mcp/mrc-board-mcp.mjs"

# global (all projects) — copy the exact command from “Copy Manual MCP Setup Command”
```

In **mrc-agent → Agent Center → MCP** you can also add a local server by hand: command =
`<vscode exec path> <extension>/mcp/mrc-board-mcp.mjs` (space-separated arguments), environment
`ELECTRON_RUN_AS_NODE=1` and `MRC_BOARD_DB_PATH=<project>/.opencode/mrc-board/board.db`.

### B. Development / running the web app directly

Requires Node 22.5+ (uses the built-in `node:sqlite`, no native build step).

```bash
npm install
npm run dev          # http://localhost:3000
# data: ./.opencode/mrc-board/board.db (created & seeded on first request)
```

- `MRC_BOARD_DB_PATH=/path/to/board.db` overrides the database path.
- `npm run build && npm start` for production (`output: "standalone"` → `.next/standalone/server.js`
  runs with plain `node server.js`, env `PORT`, `HOSTNAME`, `MRC_BOARD_DB_PATH`).
- Rebuilding the VS Code extension:

```bash
npm run build                          # fresh .next/standalone
cd extensions/mrc-board
node build.mjs                         # tsc → dist/, bundles server/ + mcp/
vsce package --no-dependencies --allow-missing-repository   # → mrc-board-0.1.0.vsix
```

## The board (UI)

- **Boards → lists → cards**: multiple boards with a quick switcher in the sidebar; new boards
  start with `Todo / Doing / Done` and starter labels (`Design`, `Brand`, `Marketing`, `Ops`).
- **Drag & drop** cards between lists and reorder inside a list.
- **Cards**: title, description, **labels** (colours, create your own), **due date**
  (Today / Tomorrow / +1 week, “Due today”, “Overdue · Dec 28”, red ring when overdue),
  **checklist** (items + progress pill `✓ 2/4`), **priority** (Low / Medium / High),
  **comments**, **templates** (save a card as a template, use it from any list's
  `☆ Templates` popover), **archive** (Archive drawer with Restore / Delete forever).
- **Search** (live, title + description, `/` to focus), **filters** (labels + due state,
  active chips, “Showing X of Y cards”), drag is paused while filtering.
- **Undo** toast (~6 s) when you delete a card; soft-deleted cards are hidden and restored
  with all their labels, checklist, comments, priority and position.
- **Export / Import JSON** (board menu ⋯): download all boards as one JSON backup, or import
  and replace everything (with confirmation + validation).
- **Dark mode** (☾ / ☀ in the header) and **English / فارسی (RTL)** (button in the header:
  translates the UI, flips to RTL, switches to the Vazirmatn font, Jalali dates for Persian).
  Both preferences are saved in `localStorage`.
- **Keyboard**: `/` search, `n` new card in the first list, `Esc` close popovers/modals.

## For AI agents

- **MCP server** `mcp/mrc-board-mcp.mjs` (stdio, zero dependencies, works even when the web
  UI/server is not running; it talks directly to the SQLite file). 16 tools:

  `list_boards`, `create_board`, `get_board`, `search_cards`, `create_card`, `update_card`,
  `move_card`, `create_list`, `rename_list`, `add_checklist_item`, `set_checklist_done`,
  `add_comment`, `create_label`, `archive_card`, `trash_card`, `use_template`.

  - `create_card({ columnId, title, description?, dueDate?, priority? })`
  - `update_card({ cardId, title?, description?, dueDate?, priority?, labelIds? })` — `null` clears
    `dueDate` / `priority`; `labelIds` replaces the card's labels.
  - `move_card({ cardId, toColumnId, toIndex? })` — `0` = top, omitted = end (takes care of
    re-numbering the whole list).
  - `archive_card` / `trash_card` are reversible; there is no hard delete tool on purpose.
- **Skill** `SKILL.md` (shipped in the extension, written to `.opencode/skills/mrc-board/`):
  tells the agent when and how to use the board (add bugs → `Todo`, start work → `Doing`,
  finish → `Done`, break into steps → checklist, …).
- **HTTP API** (when the server/app is running, default `http://127.0.0.1:47123` — no auth,
  loopback only):

| Route | Methods |
|---|---|
| `/api/boards` | `GET`, `POST {title}` |
| `/api/boards/[id]` | `GET` → `{board, boards, archived}`, `PATCH {title}`, `DELETE` |
| `/api/columns` | `POST {boardId, title}` |
| `/api/columns/[id]` | `PATCH {title}`, `DELETE` |
| `/api/cards` | `POST {columnId, title, description?}` |
| `/api/cards/[id]` | `GET`, `PATCH {title?, description?, dueDate?, priority?, labelIds?}`, `DELETE` (hard) |
| `/api/cards/[id]/archive` | `POST {archived}` |
| `/api/cards/[id]/trash` | `POST {trashed}` (soft delete / Undo) |
| `/api/cards/[id]/checklist` | `POST {text}` |
| `/api/cards/[id]/comments` | `POST {text}` |
| `/api/checklist/[id]`, `/api/comments/[id]` | `PATCH` / `DELETE` |
| `/api/cards/move` | `POST {cardId, toColumnId, orderedCardIds}` (full target order) |
| `/api/labels` | `POST {boardId, name, color}` — `pink \| purple \| yellow \| mint \| sky \| peach` |
| `/api/templates`, `/api/templates/[id]`, `/api/templates/[id]/use` | `POST {boardId, cardId}`, `DELETE`, `POST {columnId}` |
| `/api/export`, `/api/import` | `GET` backup JSON · `POST` replace everything |

## Data & git

- The whole board is **one SQLite file** at `<project>/.opencode/mrc-board/board.db`.
  Commit it with the project to move the board between machines. `*.db-wal`, `*.db-shm`,
  `*.db-journal` are ignored (WAL is off on purpose so the `.db` is always self-contained).
- Schema migrations run automatically on start (existing data is kept).
- Delete the `.db` to start fresh (a seeded “Launch Plan 🚀” demo board is created).
- `Export JSON` in the board menu is a human-readable snapshot if you prefer that in git.

## Project layout

```
app/, components/, lib/        Next.js app (UI + API + SQLite layer)
mcp/mrc-board-mcp.mjs          MCP server (stdio)
extensions/mrc-board/          VS Code extension (src/extension.ts, build.mjs, skill/)
design/                        FigCraft design file + PNG previews
.opencode/mrc-board/board.db   this project's own board (the database)
.opencode/skills/mrc-board/    agent skill (same as in the extension)
opencode.json                  registers the MCP server for agents working in this repo
```

## Troubleshooting

- **Agent doesn't see the `mrc-board` tools** — reload the VS Code window after installing /
  first activation, run “mrc-board: Set up MCP & Skill for Agents”, and check
  `Agent Center → MCP` (or `opencode.json` in the project) for `mcp.servers.mrc-board`.
- **Board shows “mrc-board could not start”** — check the **mrc-board** output panel; usually
  the preferred port is busy (pick another in settings) or the extension bundle is missing
  `server/` (rebuild with `node build.mjs`).
- **Browser URL not reachable from another device** — set `mrc-board.network` to `lan`
  (and remember there is no login).
- **`<workspace>` board file** — the extension uses the **first folder** in the workspace;
  open the project folder itself as the workspace root.

## Design

- FigCraft source: `design/trellite-design.figcraft` (pages: Trellite — Screens,
  Phase 2 — Smart Cards, Phase 3 — Delight & Backup)
- PNG previews: `design/previews/`

فارسی: [README.fa.md](README.fa.md)
