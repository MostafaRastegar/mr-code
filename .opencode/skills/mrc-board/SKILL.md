---
name: mrc-board
description: The task/bug board for this project (mrc-board, a local kanban kept in .opencode/mrc-board/board.db). Use whenever the user mentions their board, tasks, bugs, to-dos or asks to add / edit / move / finish cards — through the `mrc-board` MCP tools (list_boards, get_board, search_cards, create_card, update_card, move_card, ...).
---

# mrc-board (project task & bug board)

Every project keeps its own board in `.opencode/mrc-board/board.db` (commit it with git to
move it between machines). Boards hold lists (usually Todo / Doing / Done) and cards — the
user's tasks, bugs and ideas. The `mrc-board` MCP server reads/writes that SQLite file
directly, so nothing needs to be running.

## Mandatory workflow

Every task, bug, refactor, docs change, release chore or agent-proposed idea MUST be tracked on
the board before any work starts.

1. Read before writing: use `get_board` / `search_cards` to find existing cards and real ids
   (labels, columns, cards). Do not duplicate an existing card.
2. Register first: `create_card` in the `Todo` list with a clear title and `description`
   (what to do, why, acceptance criteria, files/areas involved), plus `priority`
   (`high` / `medium` / `low`).
3. Label every card immediately after creation: `create_card` does NOT accept labels, so call
   `update_card({ cardId, labelIds })` with its primary label. Every card MUST have exactly one
   primary label: `story`, `issue`, `bug` or `release`. Use `block` only as an additional label
   when the card is blocked (never as the only label). Create missing labels with
   `create_label` (check `get_board` first).
4. Break multi-step work into checklist items with one `add_checklist_item({ cardId, text })`
   per step.
5. Agent-proposed work stays in `Todo` until the user approves it; add a comment explaining why
   it is proposed.
6. Status flow: start → read ALL card comments first, then `move_card` to `Doing` at the top
   (`toIndex: 0`). Finish → tick every checklist item with `set_checklist_done({ itemId, done: true })`,
   `move_card` to `Done`, then leave a closing `add_comment` (what changed, files touched, how it
   was verified, follow-ups).
7. Blocked → keep the card in `Doing`, add the `block` label alongside the primary one, and
   comment the blocker; remove `block` and comment what unblocked it when resolved.
8. Comments are the handoff record between agents: reply on the card to every open question or
   note with `add_comment`, and leave context on the card whenever you stop. Unanswered comments
   are not allowed.

## MCP tools (server: `mrc-board`)

- `list_boards`, `get_board({ boardId? })`, `search_cards({ query, boardId? })` — read first to get ids.
- `create_board({ title })` — new board with Todo / Doing / Done + starter labels.
- `create_card({ columnId, title, description?, dueDate?, priority? })` — add at the bottom of a list. This tool does NOT accept labels.
- `update_card({ cardId, title?, description?, dueDate?, priority?, labelIds? })`
  — `priority`: low | medium | high | null · `dueDate`: YYYY-MM-DD | null · `labelIds` replaces labels.
  To label a newly created card, call `update_card({ cardId, labelIds: [...] })` immediately after `create_card`.
- `move_card({ cardId, toColumnId, toIndex? })` — move between lists or reorder (0 = top).
- `add_checklist_item({ cardId, text })`, `set_checklist_done({ itemId, done? })` — break a card down.
- `add_comment({ cardId, text })`, `create_list({ boardId, title })`, `rename_list({ columnId, title })`,
  `create_label({ boardId, name, color })`, `archive_card({ cardId, archived })`,
  `trash_card({ cardId, trashed })` (Undo-able soft delete), `use_template({ templateId, columnId })`.

## Labels

Every card MUST have exactly one primary label: `story`, `issue`, `bug` or `release`.
`block` is additive only and never the only label. Check `get_board` for the board's label ids
(never guess ids) and create missing labels with `create_label`.

## Typical flows

- "Add a bug: login page crashes" → `get_board`; create the card in the to-do/backlog list (usually
  `Todo`), then immediately `update_card` with the `bug` label id; if the user gives severity, map
  it to priority (high/medium/low); details → `description`.
- Every new card → `create_card` first, then `update_card({ cardId, labelIds })` with its primary label; verify `labels` is non-empty in the returned card or board.
- "What's on my board?" / "what's overdue?" → `get_board`; summarize per list with priority,
  due date, labels, checklist progress and comment count.
- "I'm starting on X" → `move_card` to `Doing` (top). "X is done" → tick checklist, `move_card` to `Done`, add closing comment.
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
GET    /api/boards/<id>                 # {board:{labels,templates,columns:[{cards}]}, boards, archived}
POST   /api/cards                       # {columnId,title,description?}
PATCH  /api/cards/<id>                  # {title?,description?,dueDate?,priority?,labelIds?}
POST   /api/cards/move                  # {cardId,toColumnId,orderedCardIds:[...all cards of target list in order]}
POST   /api/cards/<id>/comments         # {text}
POST   /api/cards/<id>/checklist        # {text}
PATCH  /api/checklist/<itemId>          # {done:true|false}
POST   /api/cards/<id>/archive          # {archived:true|false}
POST   /api/cards/<id>/trash            # {trashed:true|false}
DELETE /api/cards/<id>                  # hard delete
GET    /api/export                      # backup JSON   ·   POST /api/import (replaces everything)
```

## Rules

- Every card has exactly one primary label (`story` / `issue` / `bug` / `release`); `block` is additive only.
- `create_card` cannot set labels — always follow it with `update_card({ cardId, labelIds })`.
- Read before writing; never guess ids.
- Prefer `archive_card` over deleting; `trash_card` is recoverable, `DELETE` is permanent.
- Never edit the SQLite file by hand while the app/extension is running — use the tools/API.
- If the `mrc-board` tools are missing, tell the user to run the "mrc-board: Set up MCP & Skill"
  command in VS Code (or reload the window).
