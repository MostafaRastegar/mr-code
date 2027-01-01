# Changelog

All notable changes to mrc-board will be documented in this file.

## [0.2.0] - 2027-01-01

### Added

- stable short card IDs (`C-1`, `C-2`, …) stored in SQLite, returned as `shortId` by the HTTP API and MCP tools, accepted anywhere `cardId` is passed, searchable, and shown on cards and in the card modal with a one-click copy-to-clipboard button; added the `get_card` MCP tool

### Changed

- reduced VSIX size by pruning unused standalone artifacts (sharp/@img image-optimization binaries, font metrics, `.nft.json` trace files, source maps and type declarations)
- aligned extension packaging with the MRCode extension guidelines: esbuild CJS bundle, `npm run typecheck` / `npm run build` / `npm run package` scripts, marketplace metadata, and LICENSE/CHANGELOG/icon included in the VSIX

### Fixed

- clicking the mrc-board Activity Bar icon now opens the board in a movable editor tab and focuses the existing tab instead of opening a sidebar split view, in both MRCode and VS Code (VS Code redirects the sidebar view to the editor panel)
- the Marketplace/VSIX README now embeds board screenshots using absolute raw GitHub URLs (matching mrc-agent), so images render in the published extension description instead of being missing

## [0.1.0] - 2026-12-31

### Added

- initial mrc-board extension: bundled local Next.js board server, SQLite board in `.opencode/mrc-board/board.db`, sidebar view and editor panel, browser opener, MCP server + skill auto-setup, and port/network/auto-setup settings
