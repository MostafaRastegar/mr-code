# Feature Change Map

Use this map to find every documentation page affected by a change. Always confirm against the source code and the current nav in `documentation/mkdocs.yml`.

## Detection checklist

Before coding, ask:

- Does the change add/remove/rename a **setting**? → settings tables and feature page.
- Does it add/change a **command**, menu item, or **keybinding**? → shortcuts reference + command table + feature page.
- Does it change **UI labels, layout, tabs, buttons, or flows**? → user guide/Agent page + screenshot placeholder with the exact new location.
- Does it change **defaults or behavior** of an existing feature? → update the prose and tables on the feature page, not just the changelog.
- Does it add a **new extension, page, or major capability**? → nav entry, section page, landing highlight/cards, reference updates.
- Does it change **browser/remote** behavior? → browser/remote getting-started + remote guide + architecture/remote-development.
- Does it change **APIs, IPC, crates, or extension host**? → architecture pages + reference pages + `docs/` notes.
- Does it fix a **user-visible error**? → troubleshooting page (general and/or Agent).
- Does it change **branding, version, or release**? → `documentation/overrides/main.html`, landing version note, `CHANGELOG.md`, `documentation/docs/changelog.md`, `extensions/*/CHANGELOG.md`, and compare links at the bottom of `documentation/docs/changelog.md`.
- Is it a user-visible **feature or fix** (`feat`/`fix`/`perf`)? → it always needs a release-note entry in both `CHANGELOG.md` and `documentation/docs/changelog.md`; release notes must never lag behind shipped versions.

## Area → docs pages

### Desktop UI / workbench (`src/components/`, `src/stores/`, `src/lib/`)
- `user-guide/ui-tour.md`
- `user-guide/layouts.md` (titlebar presets, Customize Layout, columns)
- `user-guide/navigation.md` (Activity Bar, Command Palette, Quick Open, symbols, tabs)
- `user-guide/editor-features.md` (Monaco features, editor toolbar)
- `user-guide/themes-and-appearance.md` (themes, fonts, zoom)
- `user-guide/keyboard-shortcuts.md` and `reference/keyboard-shortcuts-reference.md`
- `reference/configuration-options.md` and `user-guide/settings-and-configuration.md`
- `index.md` (feature cards/highlights if user-facing)

### Explorer, files, search, workspaces
- `user-guide/navigation.md`
- `user-guide/search.md`
- `user-guide/multi-root-workspaces.md`
- `getting-started/first-project.md` (if the first-run flow changes)

### Terminal (`crates/mrcode-terminal`, terminal components)
- `user-guide/integrated-terminal.md`
- `getting-started/remote-server.md` (remote PTY behavior)
- `reference/cli-commands.md` / config if profiles/options changed

### Git (`src-tauri` git commands, SCM components, `extensions/git-history`)
- `user-guide/git-integration.md`
- `extensions/recommended-extensions.md` (Git History)
- `reference/configuration-options.md` (git settings)

### Debugging / LSP (`crates/mrcode-lsp`, `crates/mrcode-dap`, debug components)
- `user-guide/debugging.md`
- `architecture/lsp-integration.md`
- `extensions/recommended-extensions.md` (Python/C++ debuggers)
- `reference/configuration-options.md` / `reference/vscode-compatibility-matrix.md` if API coverage changes

### Extensions and extension host (`extension-host/`, `src-tauri/src/session/extensions.rs`, `extensions/*`)
- `extensions/installing-extensions.md`
- `extensions/managing-extensions.md`
- `extensions/marketplace.md`
- `extensions/recommended-extensions.md`
- `architecture/extension-system.md`, `architecture/vscode-compatibility.md`
- `extension-development/*.md` (API, activation events, providers, webviews, publishing)
- `reference/vscode-compatibility-matrix.md`, `reference/network-and-data.md`
- `mkdocs.yml` nav when adding a new extension docs section

### Browser mode and remote backend (`src/lib/browser/`, `crates/mrcode-remote`, remote UI)
- `getting-started/browser-mode.md`
- `getting-started/remote-server.md`
- `guides/remote-ssh.md`
- `architecture/remote-development.md`
- `reference/cli-commands.md` (`mrcode-server` options)
- `reference/ipc-protocol.md`, `reference/network-and-data.md`
- `user-guide/ui-tour.md` (Remote dialog/status bar)

### MRCode Agent extension (`extensions/mrc-agent/`)
- `agent/overview.md` — capabilities, requirements, architecture
- `agent/installation.md` — install, OpenCode discovery, setup
- `agent/quick-start.md` — first-run flow
- `agent/chat-sidebar.md` — tabs, header, session bar, messages, changes, context
- `agent/composer.md` — slash commands, mentions, attachments, shell mode, model/effort, queueing
- `agent/ask-mode-btw.md` — `/btw` and Ask tab
- `agent/context-commands.md` — context menu actions, keybindings, prompt format
- `agent/agent-center.md` — center tabs and behavior
- `agent/permissions.md` — permission cards, workspace rules, Auto Approve (`mrc-agent.autoApprove.*`)
- `agent/git-commit-messages.md` — commit generation flow
- `agent/settings.md` — **full** `mrc-agent.*` settings and command list (update whenever `extensions/mrc-agent/package.json` contributions change)
- `agent/troubleshooting.md` — common errors and fixes
- `extensions/recommended-extensions.md` — if the extension blurb changes

### Crates / architecture / libraries (`crates/*`, `docs/`, root `Cargo.toml`)
- `architecture/overview.md`, `architecture/rust-backend.md`
- `architecture/ipc-design.md`, `reference/ipc-protocol.md`, `reference/tauri-commands.md`
- `architecture/security.md`, `architecture/telemetry.md`, `architecture/performance.md`
- `docs/library-guide.md` (root dev notes, not the published site)
- `documentation/docs/contributing/*.md` for build/test/release command changes

### Build, CI, release, contribution workflow (scripts, workflows, package.json)
- `contributing/building-from-source.md`
- `contributing/development-setup.md`
- `contributing/testing.md`
- `contributing/code-style.md`
- `contributing/pull-request-guidelines.md`
- `contributing/release-guide.md`
- `getting-started/installation.md` when prerequisites/commands change

## Versioning / release
- `CHANGELOG.md` at repo root and `documentation/docs/changelog.md`
- `documentation/overrides/main.html` (announcement version/features)
- `documentation/docs/index.md` version note if shown
