# Changelog

All notable changes to mrc-board will be documented in this file.

## [0.2.0] - 2027-01-01

### Added

- stable short card IDs (`C-1`, `C-2`, …) stored in SQLite, shown on cards and in the card modal with a one-click copy-to-clipboard button, and accepted anywhere a `cardId` is passed
- server-side card search and label filtering, board metadata endpoint, and card search filters in the board UI
- `get_card` MCP tool and short-ID lookup support in the MCP server

## [0.1.0] - 2026-12-31

### Added

- initial mrc-board app: Next.js board with SQLite storage in `.opencode/mrc-board/board.db`, columns, cards, labels, templates, archive, drag-and-drop, MCP server, and responsive mobile layout
