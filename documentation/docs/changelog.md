---
title: Changelog
description: A chronological record of all notable changes to MRCode, following the Keep a Changelog format.
---

# Changelog

All notable changes to MRCode are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

Work in progress for the next release. See the [Roadmap](roadmap.md) for planned features.

### Added

- db-explorer README and documentation site now include screenshots of the connections/schema tree, workbench database browser and table data, SQL editor, ER diagram, dashboard, and Redis browser
- db-explorer workbench now has a toggleable **Explorer** pane that lists databases, PostgreSQL schemas, and tables/views without writing SQL, with filter, refresh, active-table highlighting, click-to-preview rows, and a prefilled `SELECT ... LIMIT 100` query action per table; SQLite shows a `main` database node above its tables
- image, SVG and CSV/TSV previews in the editor: raster images open in a zoomable image preview; SVG opens as highlighted XML with a rendered preview toggle; CSV/TSV opens with distinct delimiter/header/string/number/text syntax highlighting and a table preview toggle (Ctrl+Shift+V)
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
- newly installed extensions are enabled and activated automatically instead of staying inactive until you click **Enable** manually
- mrc-board now starts in MRCode: the bundled extension-host Node.js runtime was upgraded from v20.19.0 to v22.24.0, providing the built-in `node:sqlite` module required by the board server and MCP server (previously board API requests returned HTTP 500 and extension activation timed out)
- clicking the **mrc-board** Activity Bar icon now opens the board in a movable editor tab (and focuses the existing tab) instead of opening a sidebar split view in both MRCode and VS Code
- mrc-agent `@terminal` / `/terminal` now keep chat messages compact with a live terminal reference instead of pasting the full terminal buffer, and `read_terminal` accepts `waitSeconds` to wait for new log lines
- mrc-agent live terminal reading works in both MRCode and Visual Studio Code
- extension host falls back from bubblewrap when its child processes cannot write to sockets in the sandbox, fixing mrc-agent hanging at "Starting OpenCode server…" on systems with AppArmor `unpriv_bwrap`
- installed extensions no longer lose all contributions when a command uses a string icon, so extension views such as MRCode Agent appear correctly
- mrc-agent live terminal output now shows a clear, visible message when unavailable (including in Visual Studio Code) and keeps `/terminal` text instead of clearing it
- mrc-agent composer bug and deep-plan quick actions now insert their slash command and react even when the skill list is not loaded, without attaching the matching skill file
- mrc-agent Operations panel is now isolated per session so running shells and subagents from other sessions no longer appear

---

## [1.2.0] - 2026-12-30

### Added

- highlight active results and navigate with F4

---

## [1.1.0] - 2026-12-30

### Added

- add upstream publishing and change tree view

---

## [1.0.3] - 2026-12-30

### Fixed

- preserve split UTF-8 output and send initial resize

---

## [1.0.2] - 2026-12-30

### Fixed

- focus terminal before hiding on toggle shortcut

---

## [1.0.1] - 2026-12-30

### Fixed

- support Ctrl+Shift+C/V copy and paste

---

## [1.0.0] - 2026-12-29

### Added

- **Extension marketplace**: dynamic GitHub-backed MRCode extension gallery, update counts on the Activity Bar icon, external marketplace links, and packaged VSIX artifacts
- **Custom layouts and workbench**: VS Code-style layout editor, fixed-width centered layout, draggable activity bar, and reliable split resizing
- **Keybindings and shortcuts editor**: when-clause conditions, persistent overrides/removals, and editor context-menu actions
- **Settings and configuration**: layered VS Code configuration, import filtering and sparse JSON save, extension settings tracking/pruning, and workspace diagnostics sync
- **Python and C++ tooling**: native Python/C++ debugger and language extensions, bundled formatters, and the `db-explorer` extension
- **Git and remote**: branch switcher in the status bar, create-branch-from, periodic auto-fetch, remote workspaces, SSH tunnelling, and remote backends
- **mrc-agent 1.x**: Agent Center, git change review, composer drafts, operations/subagent views, plan mode, `/btw` side questions with Ask-agent override and quick guide, Auto Approve/YOLO, git commit/push permissions, and cross-platform OpenCode auto-detection with a setup/install panel
- **Documentation**: captured screenshots across the site, Agent guide, and release/extension-development guides

### Changed

- Release builds use thin LTO, lld, mimalloc, and threaded xz compression for `.deb` bundles
- Added local semantic release automation that bumps package versions and changelogs from conventional commits; workspace versions aligned to 1.0.0
- Extension host starts lazily on demand; IPC requests are processed concurrently; OpenCode processes are cleaned up on exit

### Fixed

- Git diff viewer reads file contents at HEAD; deleted/untracked files handled in staging and discard
- Extension host webview panel creation serialized; workspace folders synced and API readiness awaited; extensions kept enabled on shutdown
- Terminal graceful shutdown, poisoned lock recovery, default `TERM`/`COLORTERM`, and profile selection
- Editor paste shortcuts and native clipboard bridge; context menu merged into the editor; New File/Window shortcuts
- Agent optimistic updates roll back safely; running shells scoped to the active session; native OS notifications preferred

---

## [0.3.0] - 2026-12-22

### Added

- **Browser mode** with local filesystem editing via File System Access API, OPFS fallback, and IndexedDB handle persistence
- **`mrcode-server`** (`crates/mrcode-remote`) HTTP JSON RPC + SSE backend for terminal, Git, Agent, remote workspace files, search, and replace
- **`mrcode-agent`** crate: Tauri-independent OpenCode Agent manager with `EventEmitter`, used by desktop and remote server
- **Remote Server dialog** with URL/token connection, server info, remote folder opening, and auto-reconnect
- **Agent Center** and full Agent API surface (sessions, prompts, permissions, models, commands, shells, forms, integrations, plugins, MCP, credentials)
- **Desktop UX**: custom compact titlebar, multi-column draggable layouts, layout presets, MRCode icons
- **Browser built-ins**: local command, keybinding, menu, and activity bar registries; session/workspace persistence
- **`npm run server`** convenience script

### Changed

- `src/lib/tauri.ts` now routes to a real browser backend instead of mock responses
- Remote Git and Agent operations execute on the server for browser workspaces
- Documentation refreshed for browser mode, remote backend, current crate layout, and new package scripts
- Telemetry and CLI documentation corrected to match the implementation (no telemetry pipeline; `mrcode-server` options documented instead of non-existent desktop flags)

### Fixed

- Terminal shutdown/close crash fixes and poisoned lock recovery
- Browser filesystem create/rename edge cases
- Browser search column offsets
- Git diff path handling
- Browser mode titlebar window controls no longer call unavailable Tauri window methods

## [0.1.0-alpha] - 2025-11-01

Initial alpha release of MRCode. This release establishes the core editing experience, extension system, terminal, git integration, and language intelligence features.

### Added

#### Core Editor

- **Monaco Editor integration** with full support for IntelliSense, multi-cursor editing, minimap, bracket matching, code folding, and 200+ built-in language grammars
- **Tauri v2 backend** with 48 Rust command modules covering file operations, git, terminal, search, debugging, themes, keybindings, and more
- **Next.js frontend** with reactive UI shell, split views, and panel management
- **File operations** -- open, save, save as, rename, delete, and move with async Rust I/O
- **Tab management** -- multi-tab editing with dirty indicators, tab reordering, and tab context menus
- **Command palette** with fuzzy search across all registered commands
- **Activity bar** with Explorer, Search, Source Control, Extensions, and Debug views
- **Sidebar** with collapsible tree views and resizable panels
- **Status bar** showing language mode, encoding, line/column position, git branch, and notifications

#### Language Intelligence

- **LSP client** (tower-lsp) with multi-server support and automatic server discovery
- **4 built-in language server configurations** for Python (Pyright), Rust (rust-analyzer), Go (gopls), and JSON (vscode-json-language-server). Additional language servers can be added through extensions
- **Auto-completion** with LSP-driven suggestions, documentation preview, and signature help
- **Go-to-definition** and **find references** with peek views and cross-file navigation
- **Hover documentation** showing type information, documentation, and function signatures
- **Diagnostics** with inline error/warning squiggles and a dedicated Problems panel
- **Tree-sitter syntax analysis** scaffolded (stub -- not yet functional; the `parse()` function returns empty results pending tree-sitter integration)
- **Semantic highlighting** via LSP semantic tokens

#### Extension System

- **Node.js extension host** running in a separate process, communicating via NNG (nanomsg) IPC with `serde_json` JSON messages
- **VS Code API compatibility** at approximately 75% coverage, including core namespaces:
    - `vscode.languages` -- language feature providers, diagnostics, completions
    - `vscode.workspace` -- file system access, configuration, workspace folders
    - `vscode.window` -- editors, terminals, UI elements, notifications
    - `vscode.commands` -- command registration and execution
    - `vscode.extensions` -- extension metadata and inter-extension communication
    - `vscode.env` -- environment information, clipboard, URI handling
    - `vscode.debug` -- debug session management
- **Extension marketplace integration** -- search and install extensions through the VS Code Marketplace gallery API, plus local `.vsix` installation
- **VSIX package installation** -- install extensions from local `.vsix` files
- **Activation events** -- onLanguage, onCommand, onView, workspaceContains, onStartupFinished, and `*`
- **Extension contributions** -- commands, keybindings, menus, configuration, themes, snippets, grammars, and views
- **Webview API** -- extension-hosted webview panels with messaging
- **Tree view API** -- custom sidebar tree views with data providers

#### Git Integration

- **Native git operations** via the `git2` Rust crate (no external `git` binary required)
- **Repository detection** with automatic `.git` directory discovery
- **Status tracking** -- modified, staged, untracked, and conflicted file indicators in the Explorer and SCM view
- **Staging and unstaging** -- stage individual files, hunks, or all changes
- **Committing** -- commit message editor with multi-line support and amend option
- **Diff viewer** -- inline and side-by-side diff views with syntax highlighting
- **Branch management** -- create, switch, rename, and delete branches
- **Remote operations** -- push, pull, fetch with credential support (HTTPS and SSH)
- **SCM sidebar view** -- dedicated source control panel with grouped changes

#### Terminal

- **Integrated terminal** powered by xterm.js for rendering and portable-pty for PTY management
- **Multiple terminal instances** with a tabbed interface
- **Shell auto-detection** for bash, zsh, fish, PowerShell, and cmd
- **Cross-platform support** -- native PTY handling on macOS, Linux, and Windows
- **Customizable appearance** -- configurable font family, font size, colors, cursor style, and scrollback buffer size

#### Search

- **Find in files** with full-text search across the workspace, powered by ripgrep
- **Regex search** with regular expression pattern matching
- **Search results view** with grouped results, file context preview, and click-to-navigate

#### Debug

- **Debug Adapter Protocol (DAP) support** -- launch and attach debug sessions
- **Breakpoints** -- line breakpoints, conditional breakpoints, and logpoints
- **Debug toolbar** -- continue, pause, stop, and restart work via DebugManager state transitions; step over, step into, and step out are scaffolded (stub)
- **Variables and watch** -- inspect variables and add watch expressions
- **Debug console** -- evaluate expressions during debug sessions

#### Customization

- **Theme system** -- dark and light themes with VS Code-compatible color theme support
- **Icon themes** -- file icon themes loaded from extensions
- **Keybinding system** -- VS Code-compatible keybinding format with extension contributions
- **Settings system** -- user and workspace scopes, JSON-based configuration with defaults
- **Snippet support** -- VS Code snippet format for custom code templates

#### Platform

- **Cross-platform support** for macOS (Intel and Apple Silicon), Linux (x86_64 and aarch64), and Windows (x86_64)
- **Native installers** -- `.dmg` (macOS), `.deb` and `.AppImage` (Linux), `.msi` and `.exe` (Windows)
- **Single portable binary** option via Tauri build system
- **Install size under 30 MB** across all platforms

### Known Issues

- Some VS Code extensions may not activate due to incomplete API coverage (~75%). Extensions relying on unimplemented APIs will fail gracefully with an error in the extension host log.
- Remote development is available in 0.3.0 through browser mode + `mrcode-server`; bundled SSH/WSL/container orchestration is not included.
- Notebook / Jupyter support: the extension host API (`vscode.notebooks`) is implemented, but frontend rendering is incomplete.
- The Settings UI is JSON-only; a visual settings editor is in development.
- The keybinding editor does not yet support visual editing; keybindings must be configured via `keybindings.json`.
- Some debugger adapters may not auto-discover correctly; manual `launch.json` configuration may be required.
- Auto-update is not yet available; updates require manual download and installation.
- Debug stepping commands (`step_over`, `step_into`, `step_out`) are stubbed -- they validate the session but do not communicate with the debug adapter yet.
- Git pull only supports fast-forward merges; diverged histories require manual resolution via the terminal.

### Platform-Specific Notes

- **macOS** -- Universal binary supports both Intel and Apple Silicon. Requires macOS 12 (Monterey) or later for WebKit compatibility.
- **Linux** -- Requires WebKitGTK 4.1+. Tested on Ubuntu 22.04+, Fedora 38+, and Arch Linux. Wayland and X11 are both supported.
- **Windows** -- Requires WebView2 runtime (automatically installed by the `.msi` installer). Tested on Windows 10 21H2+ and Windows 11.

---

## What's Next

See the [Roadmap](roadmap.md) for the full development plan. Key priorities for the next release (v0.2.0-alpha):

- Replace in files (bulk operations across workspace)
- Search filters (include/exclude patterns, file type filters)
- Visual keybinding editor with conflict detection
- Settings UI (searchable, visual settings editor beyond JSON editing)
- Tree-sitter integration (completing the stub implementation)
- Full debug stepping via DAP adapter communication

---

## Contributors

MRCode is built by a growing community of contributors. Thank you to everyone who has contributed code, reported bugs, tested pre-release builds, and provided feedback.

- See the full list of contributors on [GitHub](https://github.com/dmware-net/mrcode/graphs/contributors)
- Want to contribute? Check out the [Contributing Guide](contributing/building-from-source.md)

---

<!-- Link definitions -->
[Unreleased]: https://github.com/dmware-net/mrcode/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/dmware-net/mrcode/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/dmware-net/mrcode/compare/v1.0.3...v1.1.0
[1.0.3]: https://github.com/dmware-net/mrcode/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/dmware-net/mrcode/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/dmware-net/mrcode/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/dmware-net/mrcode/compare/v0.3.0...v1.0.0
[0.3.0]: https://github.com/dmware-net/mrcode/compare/v0.1.0-alpha...v0.3.0
[0.1.0-alpha]: https://github.com/dmware-net/mrcode/releases/tag/v0.1.0-alpha
