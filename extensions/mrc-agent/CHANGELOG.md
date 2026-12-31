# Changelog

All notable changes to mrc-agent will be documented in this file.

## [1.6.0] - 2026-12-31

### Added

- rebrand mrcode extensions and improve container tools

### Fixed

- composer bug and deep-plan quick actions now insert their slash command and work even when the skill list is not loaded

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
