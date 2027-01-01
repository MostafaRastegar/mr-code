---
name: mrc-board
description: The task/bug board for this project (mrc-board, a local kanban kept in .opencode/mrc-board/board.db). Use whenever the user mentions their board, tasks, bugs, to-dos or asks to add / edit / move / finish cards — through the `mrc-board` MCP tools (list_boards, get_board, search_cards, create_card, update_card, move_card, ...).
---

# mrc-board (project task & bug board)

Every project keeps its own board in `.opencode/mrc-board/board.db` (commit it with git to
move it between machines). Boards hold lists (usually Todo / Doing / Done) and cards — the
user's tasks, bugs and ideas. The `mrc-board` MCP server reads/writes that SQLite file
directly, so nothing needs to be running.

## MCP tools (server: `mrc-board`)

- `list_boards`, `get_board({ boardId? })`, `search_cards({ query, boardId? })` — read first to get ids.
- `create_board({ title })` — new board with Todo / Doing / Done + starter labels.
- `create_card({ columnId, title, description?, dueDate?, priority? })` — add at the bottom of a list.
- `update_card({ cardId, title?, description?, dueDate?, priority?, labelIds? })`
  — `priority`: low | medium | high | null · `dueDate`: YYYY-MM-DD | null · `labelIds` replaces labels.
- `move_card({ cardId, toColumnId, toIndex? })` — move between lists or reorder (0 = top).
- `add_checklist_item({ cardId, text })`, `set_checklist_done({ itemId, done? })` — break a card down.
- `add_comment({ cardId, text })`, `create_list({ boardId, title })`, `rename_list({ columnId, title })`,
  `create_label({ boardId, name, color })`, `archive_card({ cardId, archived })`,
  `trash_card({ cardId, trashed })` (Undo-able soft delete), `use_template({ templateId, columnId })`.

- **Large boards (hundreds/thousands of cards):** prefer `get_board({ limit: 50 })` — it returns
  only the newest N cards per list plus each list's `total` and the board's `totalCards`, and pages
  archived cards too. Then page older cards of a big list (e.g. `Done`) with
  `list_cards({ columnId, offset, limit })` (oldest first, returns `total`/`hasMore`) or use
  `search_cards`. Avoid calling `get_board` without `limit` on a huge board.
- **Auto-archive:** a board can be configured (`autoArchiveDays` on the board) to move cards that
  sat in a list titled `Done` longer than N days into the archive automatically. They stay
  restorable via `archive_card({ cardId, archived: false })` and are no longer on the board.

## Typical flows

- "Add a bug: login page crashes" → `get_board`; put the card in the to-do/backlog list (usually
  `Todo`); if the user gives severity, map it to priority (high/medium/low); details → `description`.
- "What's on my board?" / "what's overdue?" → `get_board`; summarize per list with priority,
  due date, labels, checklist progress and comment count.
- "I'm starting on X" → `move_card` to `Doing` (top). "X is done" → `move_card` to `Done`.
- "Break X into steps" → one `add_checklist_item` per step.
- Search first (`search_cards`) so you update an existing card instead of duplicating it.
- Board/card titles may be English or Persian — keep them exactly as the user writes them.

## HTTP API (when the board window/server is running)

The same data is served by the local app — default `http://127.0.0.1:47123` (the VS Code
extension's port; check the status bar / `mrc-board.port`). Useful for bulk work or if MCP is
not connected:

```
GET    /api/boards                      # [{id,title,cardCount}]
POST   /api/boards                      # {title}
GET    /api/boards/<id>?cardLimit=50    # windowed board: newest N cards per list + list totals
GET    /api/boards/<id>/meta            # {updatedAt,totalCards,archivedCount,columns:[{id,total}]}
GET    /api/boards/<id>/search?q=&labels=&due=&today=  # server-side search across ALL cards
GET    /api/columns/<id>/cards?offset=&limit=          # page older cards of a list (oldest first)
POST   /api/cards                       # {columnId,title,description?}
PATCH  /api/cards/<id>                  # {title?,description?,dueDate?,priority?,labelIds?}
POST   /api/cards/move                  # {cardId,toColumnId,aboveCardId?,belowCardId?} or {orderedCardIds}
POST   /api/cards/<id>/comments         # {text}
POST   /api/cards/<id>/checklist        # {text}
PATCH  /api/checklist/<itemId>          # {done:true|false}
POST   /api/cards/<id>/archive          # {archived:true|false}
POST   /api/cards/<id>/trash            # {trashed:true|false}
DELETE /api/cards/<id>                  # hard delete
GET    /api/export                      # backup JSON   ·   POST /api/import (replaces everything)
```

## Rules

- Read before writing; never guess ids.
- Prefer `archive_card` over deleting; `trash_card` is recoverable, `DELETE` is permanent.
- Never edit the SQLite file by hand while the app/extension is running — use the tools/API.
- If the `mrc-board` tools are missing, tell the user to run the "mrc-board: Set up MCP & Skill"
  command in VS Code (or reload the window).
