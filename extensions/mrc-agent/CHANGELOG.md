# Changelog

All notable changes to mrc-agent will be documented in this file.

## [1.7.0] - 2027-01-01

### Added

- `@` mentions now search and insert workspace folders as well as files; selecting a folder attaches its path (`file://` directory URI) instead of its contents and shows it with a folder chip
- live terminal viewing: composer **Reference terminal** action, `/terminal` slash command, `@terminal` live reference resolved at send time, **Add Terminal Output to Chat** command, and bundled OpenCode `read_terminal` tool backed by the active terminal buffer in MRCode and Visual Studio Code; `read_terminal` supports `waitSeconds` to wait for new output
- command quick actions insert `/mrc-debug` and `/mrc-deep-plan` into the composer even when the skill list is not loaded

### Fixed

- terminal references stay compact in the chat instead of pasting large terminal buffers into user messages; the agent reads terminal content on demand through `read_terminal`
- extension contributions now parse leniently (string icons and per-field fallback) and the VSIX packages `builtin/opencode/plugins/mrc-terminal.ts`, fixing missing MRCode Agent view/tool after install
- live terminal output now shows unavailable/empty state notifications in the webview instead of failing silently, keeps typed `/terminal` text intact when no snapshot is available, and disables the terminal bridge in VS Code so it cannot overwrite MRCode's bridge descriptor
- Operations panel is now isolated per session: running shells keep their session ID from shell events and metadata, and shells from other sessions no longer appear in the active session
- commit message generation now handles large diffs without dropping or truncating context

## [1.6.0] - 2026-12-31

### Added

- rebrand mrcode extensions and improve container tools

### Fixed

- composer bug and deep-plan quick actions now insert their slash command and work even when the skill list is not loaded; clicking them no longer attaches the matching skill file

## [1.5.0] - 2026-12-31

### Added

- add scm commit button and todos tab

## [1.4.0] - 2026-12-30

### Added

- show estimated session and message costs

## [1.3.0] - 2026-12-30

### Added

- add workflow quick actions and responsive toolbars

## [1.2.6] - 2026-12-29

### Fixed

- reject unsupported OpenCode binaries and use absolute README image URLs

## [1.2.3] - 2026-12-29

### Fixed

- simplify setup guide with inline binary path and copy-only install commands

## [1.2.2] - 2026-12-29

### Fixed

- focus Help tab on MRC custom commands and document mrc-* workflows

## [1.2.1] - 2026-12-29

### Fixed

- move help into a Help tab and expose setup guide from composer

## [1.2.0] - 2026-12-29

### Added

- Detect the OpenCode binary on Linux, macOS, and Windows across PATH, package managers, and the desktop app
- Non-blocking setup panel with three-step guide, one-click install commands, and opencode.ai link
- Workspace and global auto-approve permissions for git commit and git push (force push still asks)
- Ask tab agent override without changing the Chat agent, plus quick guide popover in the header
