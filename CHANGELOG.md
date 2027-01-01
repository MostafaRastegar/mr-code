# Changelog

All notable changes to MRCode will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- db-explorer README and documentation site now include screenshots of the connections/schema tree, workbench database browser and table data, SQL editor, ER diagram, dashboard, and Redis browser (using absolute raw GitHub URLs in the extension README, matching mrc-board)
- db-explorer workbench now has a toggleable **Explorer** pane that lists databases, PostgreSQL schemas, and tables/views without writing SQL; clicking a table opens its data tab and a per-table query action opens a prefilled `SELECT ... LIMIT 100` query, and SQLite now shows a `main` database node above its tables in the sidebar and workbench
- image, SVG and CSV/TSV previews in the editor: raster images (`png`, `jpg`, `jpeg`, `gif`, `webp`, `bmp`, `ico`, `avif`, `apng`, `tif`, `tiff`) open in a zoomable image preview; SVG opens as highlighted XML with a rendered preview toggle; CSV/TSV opens with distinct delimiter/header/string/number/text syntax highlighting and a table preview toggle (Ctrl+Shift+V); added `read_file_data_url` for Tauri, remote server, and browser mode
- mrc-agent `@` mentions now include workspace folders and attach the selected folder path (`file://` directory URI) instead of its contents, with a folder chip in the composer
- mrc-board extension package is much smaller: the standalone server bundle now prunes unused sharp/@img binaries, font metrics, `.nft.json` traces, source maps and type declarations
- mrc-board cards now have stable short IDs (`C-1`, `C-2`, …) shown on every card and in the card modal with a one-click copy-to-clipboard button; search, HTTP API and MCP tools accept the short ID or full UUID, plus a new `get_card` MCP tool
- mrc-board extension packaging follows the MRCode extension guidelines: esbuild CJS bundle, `npm run typecheck` / `npm run build` / `npm run package` scripts, Marketplace metadata (repository, icon, banner), and LICENSE/CHANGELOG included in the VSIX
- mrc-board extension README now includes board screenshots using absolute raw GitHub URLs (same addressing convention as mrc-agent), so images render in the published Marketplace description
- responsive mobile layout for narrow viewports: bottom Activity Bar, slide-over sidebars, bottom panel sheet, touch-friendly controls, full-screen dialogs, and stacked split columns
- VS Code-style **Reveal in File Manager** and **Open Workspace Folder in File Manager** context-menu actions, **Copy Path** / **Copy Relative Path** in the editor context menu, and the `File: Reveal Active File in File Manager` command palette entry
- mrc-agent live terminal viewing: read the active MRCode terminal buffer through the composer **Add terminal output** action, `/terminal`, the **Add Terminal Output to Chat** command, and the OpenCode `read_terminal` tool

### Fixed

- automatic semantic versioning now discovers nested extension manifests such as `extensions/board/extensions/mrc-board/package.json`, matches scopes by exact package id before name, and attributes per-commit files in `--since` mode so changelogs only list changes for that package; the git hook is installed automatically by the root `prepare` script (`scripts/install-hooks.mjs`), and missed versions were backfilled (mrc-agent 1.7.0, mrc-board extension 0.2.0, board app 0.2.0)
- newly installed extensions are now enabled and activated automatically instead of staying inactive until you click **Enable** manually
- mrc-board now starts in MRCode: the bundled extension-host Node.js runtime was upgraded from v20.19.0 to v22.24.0, which provides the built-in `node:sqlite` module the board server and MCP server require (previously every board API request returned HTTP 500 and extension activation timed out)
- clicking the **mrc-board** Activity Bar icon now opens the board in a movable editor tab (and focuses the existing tab) instead of opening a sidebar split view in both MRCode and VS Code
- mrc-agent `@terminal` / `/terminal` now keep chat messages compact by inserting a live terminal reference instead of pasting the terminal buffer; `read_terminal` accepts `waitSeconds` (up to 30) to wait for new output while following logs
- mrc-agent `@terminal` mention now resolves to the latest terminal output at send time, and live terminal reading works in both MRCode and Visual Studio Code (using VS Code terminal copy commands via a separate bridge descriptor)
- extension host now probes bubblewrap networking and falls back to resource limits when the sandbox blocks Node socket writes (e.g. Ubuntu AppArmor `unpriv_bwrap`), so mrc-agent can reach the OpenCode server instead of staying on "Starting OpenCode server…"
- installed extensions no longer lose all contributions (views, commands, menus, keybindings) when a command declares a string icon such as `$(debug-stop)`, so extension views like MRCode Agent appear correctly
- mrc-agent live terminal output now shows a clear, visible message when unavailable (including in Visual Studio Code), keeps `/terminal` text instead of clearing it, and never lets the VS Code host overwrite the MRCode terminal bridge descriptor
- the mrc-agent VSIX now includes `builtin/opencode/plugins/mrc-terminal.ts` so the `read_terminal` tool is installed
- mrc-agent composer bug and deep-plan quick actions now insert their slash command and react even when the skill list is not loaded, without attaching the matching skill file
- mrc-agent Operations panel is now isolated per session so running shells and subagents from other sessions no longer appear

## [1.2.0] - 2026-12-30

### Added

- highlight active results and navigate with F4

## [1.1.0] - 2026-12-30

### Added

- add upstream publishing and change tree view

## [1.0.3] - 2026-12-30

### Fixed

- preserve split UTF-8 output and send initial resize

## [1.0.2] - 2026-12-30

### Fixed

- focus terminal before hiding on toggle shortcut

## [1.0.1] - 2026-12-30

### Fixed

- support Ctrl+Shift+C/V copy and paste

## [1.0.0] - 2026-12-29

### Added

- **Extension marketplace**: dynamic GitHub-backed MRCode extension gallery, update counts on the Activity Bar icon, external marketplace links, and packaged VSIX artifacts
- **Custom layouts and workbench**: VS Code-style layout editor, fixed-width centered layout, draggable activity bar, and reliable split resizing
- **Keybindings and shortcuts editor**: when-clause conditions, persistent overrides/removals, and editor context-menu actions
- **Settings and configuration**: layered VS Code configuration, import filtering and sparse JSON save, extension settings tracking/pruning, and workspace diagnostics sync
- **Python and C++ tooling**: native Python/C++ debugger and language extensions, bundled formatters, and the `db-explorer` extension
- **Git and remote**: branch switcher in the status bar, create-branch-from, periodic auto-fetch, remote workspaces, SSH tunnelling, and remote backends
- **mrc-agent 1.x**: Agent Center (models, profiles, skills, commands, MCP, plugins, integrations, permissions), git change review, composer drafts, operations/subagent views, plan mode, `/btw` side questions with Ask-agent override and quick guide popover, Auto Approve and YOLO mode, git commit/push permissions, and cross-platform OpenCode auto-detection with an interactive install/setup panel
- **Documentation**: captured screenshots across the site, Agent guide, and release/extension-development guides

### Changed

- Release builds use thin LTO, lld, mimalloc, and threaded xz compression for `.deb` bundles
- Added local semantic release automation (`scripts/semantic-release.mjs` + `.githooks/post-commit`) that bumps package versions and changelogs from conventional commits; workspace versions aligned to 1.0.0
- Extension host starts lazily on demand; IPC requests are processed concurrently; OpenCode processes are cleaned up on exit

### Fixed

- Git diff viewer reads file contents at HEAD; deleted/untracked files handled in staging and discard; branch creation arguments flattened
- Extension host webview panel creation serialized; workspace folders synced and API readiness awaited; extensions kept enabled on shutdown
- Terminal graceful shutdown, poisoned lock recovery, default `TERM`/`COLORTERM`, and profile selection
- Editor paste shortcuts and native clipboard bridge; context menu merged into the editor; New File/Window shortcuts
- Agent optimistic updates roll back safely; running shells scoped to the active session; native OS notifications preferred

## [0.3.0] - 2026-12-22

### Added

- **Browser mode**: the Next.js frontend now runs outside Tauri with a browser backend in `src/lib/browser/`
- **Local browser workspaces**: File System Access API with OPFS fallback and IndexedDB handle persistence; full local file CRUD, search, and replace
- **Remote backend**: new `crates/mrcode-remote` crate building `mrcode-server` with `POST /rpc`, `GET /events` (SSE), `GET /health`, CORS, and optional bearer-token authentication
- **Remote terminal, Git, Agent, filesystem, and search** commands over the remote backend
- **`crates/mrcode-agent`**: OpenCode Agent manager extracted into a Tauri-independent crate with an `EventEmitter` abstraction, used by both the desktop app and `mrcode-server`
- **Remote Server dialog** and status bar/Explorer remote connection controls with auto-reconnect
- **Agent Center**, streaming Agent events, permissions, catalogs, shells, forms, and OpenCode log output channel
- **Custom desktop titlebar**, multi-column drag-resizable layouts, layout presets, and MRCode icons
- **Command/keybinding/menu/activity-bar registries** for browser mode with built-in commands and keybindings
- **`npm run server`** script for running `mrcode-server`

### Changed

- `src/lib/tauri.ts` is now a runtime-aware wrapper: Tauri IPC in desktop, browser backend outside Tauri (replacing the old mock browser backend)
- Git diff view now reads original content from HEAD and modified content from the workspace path for both staged and unstaged views
- Browser Git on local `/browser/...` workspaces reports a clear message to use a remote workspace
- Remote Git pull/push/fetch/status/branch/stash and Agent APIs exposed through RPC
- Documentation updated for 0.3.0, browser mode, remote backend, current crate/package layout, and network/telemetry behavior

### Fixed

- Terminal close/shutdown lifecycle and poisoned lock recovery in `mrcode-terminal`
- Browser filesystem create-file existence check and rename logic
- Browser search result columns now match 1-based editor positions
- Desktop titlebar window controls and resize handles are hidden/guarded in browser mode
- Remote Agent child process keeps running across RPC requests by dispatching Agent futures on the Tokio runtime

## [0.1.0] - 2025-04-16

### Added

- VS Code extension compatibility via Node.js extension host with NNG IPC
- Monaco Editor integration with Next.js 16 (React 19) frontend
- Language provider support for 22 types: Hover, Completion, Diagnostics, SignatureHelp, Rename, CodeLens, CodeActions, Formatting, DocumentHighlights, FoldingRanges, SemanticTokens, DocumentSymbols, WorkspaceSymbols, Definitions, References, DocumentLinks, ColorPresentations, InlineCompletions, CallHierarchy, TypeDefinition, SelectionRanges, and LinkedEditing
- LSP integration via tower-lsp with connection pooling and multi-language support
- Debug Adapter Protocol (DAP) integration for debugging support
- Integrated terminal via xterm.js with PTY support (portable-pty)
- Git integration powered by libgit2 (git2 crate) — clone, diff, blame, branch management
- Extension marketplace for browsing and installing VS Code extensions
- VS Code-compatible theming via CSS custom properties
- Virtualized file tree for fast directory navigation in large workspaces
- Ripgrep-based search (integrated via ignore + grep crates)
- File watcher with notify crate for real-time change detection
- Rope-based text storage (ropey) for efficient editing
- Tree-sitter incremental parsing for syntax awareness
- Command palette and quick open for fast navigation
- Diff viewer for comparing file changes
- Extension sandbox deny-by-default security model with platform isolation
- PathValidator for filesystem access control and traversal prevention
- SecretStorage API backed by OS-native keyring
- Extension host crash recovery with exponential backoff (max 3 restart attempts)
- Resource monitoring panel (sysinfo-based)
- Configuration management system
- React component architecture with 34 components and 11 stores
- Lazy-loaded overlays for performance

### Changed

- Initial release — no prior versions to compare

### Security

- Deny-by-default extension sandbox (macOS: sandbox-exec, Linux: bubblewrap)
- PathValidator enforces workspace allowlist for all filesystem IPC
- Zip Slip prevention during VSIX extraction
- OS keyring integration for extension secret storage

## Deprecation Policy

MRCode follows Semantic Versioning. As a `0.x` project:

- **Minor releases** (`0.x.0`) may introduce breaking API changes.
- **Patch releases** (`0.x.y`) are backwards-compatible bug fixes.
- Public APIs marked with `#[deprecated]` will be kept for at least one minor release cycle before removal.
- Migration notes for breaking changes will be added to this changelog under the relevant version.

## Migration Notes

This is the initial release — no prior versions exist to migrate from.
