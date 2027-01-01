# AGENTS.md

Project-specific instructions for AI coding assistants.

## Task & Bug Workflow (mrc-board — mandatory)

Every task, bug, refactor, docs change, release chore or agent-proposed idea MUST be tracked on the project board (`.opencode/mrc-board/board.db`) before any work starts. Load and follow `.opencode/skills/mrc-board/SKILL.md`.

- Register first: search (`search_cards` / `get_board` / `get_card`) for duplicates, then `create_card` in `Todo` with description, priority, a primary label and checklist steps when multi-step. Agent-proposed work stays in `Todo` until the user approves it.
- Cards have a stable short ID like `C-12` (`shortId` in APIs, shown in the UI). Use `get_card({ cardId: "C-12" })` or pass the short ID anywhere a `cardId` is accepted to locate/reference a card, and mention the short ID when referring to a card in comments, handoffs or commits.
- Every card has exactly one primary label: `story`, `issue`, `bug` or `release`. Use `block` only as an additional label when the card is blocked.
- Status flow: start → `move_card` to `Doing` (top); finish implementation → tick all checklist items and `move_card` to `Test` for a smoke test; smoke test passes → `move_card` to `Done` and leave a closing comment (what changed, how it was verified, smoke test result, follow-ups); smoke test fails → back to `Doing` with a comment.
- Comments are the handoff record between agents: read all comments before starting, reply on the card to every open question/note with `add_comment`, and leave context on the card whenever you stop. Unanswered comments are not allowed.

## Build & Check Commands

```bash
# Frontend TypeScript check
npx tsc --noEmit

# Frontend type check
npm run check

# Rust backend type check
cd src-tauri && cargo check

# Extension host TypeScript check
cd extension-host && npx tsc --noEmit

# Next.js production build (static export to out/)
npm run build

# Full Tauri development mode
npm run tauri:dev

# Full Tauri production build
npm run tauri:build

# Lint
npm run lint
```

Before committing changes, always run:

1. `npx tsc --noEmit` (frontend TS)
2. `cd src-tauri && cargo check` (Rust)
3. `cd extension-host && npx tsc --noEmit` (extension host TS)
4. `npm run build` (Next.js production build)

## Semantic Release

- Versions bump automatically from conventional commits via `scripts/semantic-release.mjs` and `.githooks/post-commit` (no GitHub Actions required). The hook creates a follow-up `chore(release): ...` commit with the version/changelog updates and local tags.
- The root `prepare` script installs the hook automatically on `npm install`/`npm ci`; run `npm run hooks:install` manually if `git config core.hooksPath` is not `.githooks`.
- Nested extension manifests (for example `extensions/board/extensions/mrc-board/package.json`, detected by `engines.vscode`) are managed alongside direct `extensions/*` packages.
- `feat` → minor, `fix`/`perf`/`refactor`/`revert` → patch, `!`/`BREAKING CHANGE:` → major, `docs`/`chore`/`build`/`test`/`ci` → no release.
- Commit scopes matching a package (`feat(mrc-agent)`) restrict the bump; otherwise changed paths map to `mrcode`, `extensions/*`, `extension-host`, `monaco-wasm`, `packages/npm`, or `packages/pypi`.
- Preview with `npm run release:semantic:dry`; see `RELEASING.md` for manual apply/commit/tag commands.

## Project Architecture

- **Frontend**: Next.js 16 (App Router, static export) + React 19 + TypeScript + Monaco Editor + xterm.js
- **Backend**: Tauri 2.1 (Rust) with tokio async runtime
- **Extension Host**: Separate Node.js process communicating via NNG IPC (REQ/REP pattern)
- **IPC**: Tauri IPC for frontend<->Rust, NNG + serde_json for Rust<->extension-host/LSP
- **Styling**: CSS custom properties (VS Code theme compat), NO Tailwind
- **State**: Zustand-backed stores in `src/stores/` (react hooks via `useStoreValue`/`useStoreSelector` in `src/lib/hooks.ts`)
- **Components**: React components in `src/components/`, lazy-loaded overlays via `next/lazy` + dynamic import in `src/components/AppShell.tsx`, shell state controller in `src/lib/app-shell/controller.ts`

## Documentation (mandatory)

Any new feature or change to an existing feature that affects what users or developers see — UI, settings, commands, keybindings, UI labels/flows, extensions, browser mode, remote server, APIs, architecture, the MRCode Agent extension, or build/contributor workflow — MUST update the documentation site under `documentation/`.

- Load and follow `.opencode/skills/mrcode-docs/SKILL.md` before finishing the change. Use its feature-change map to find all affected pages.
- For UI changes, add or update screenshot placeholders using `.opencode/skills/mrcode-docs-screenshots/SKILL.md`.
- Every page added under `documentation/docs/` must be added to `nav:` in `documentation/mkdocs.yml`.
- Verify the docs before finishing: `.opencode/skills/mrcode-docs/scripts/verify-docs.sh` (`mkdocs build --strict` plus screenshot audit).
- Commit the docs update together with the code change.
- `documentation/` is the published MkDocs Material site; `docs/` holds in-repository developer notes. Keep them consistent on developer-facing contracts.

## Key Conventions

- Use `tokio::sync::Mutex` (NOT `std::sync::Mutex`) in any async context
- Use `tokio::task::spawn_blocking` for filesystem I/O in Tauri command handlers
- Extension host NNG recv runs in a worker thread (never blocks the Node.js event loop)
- All filesystem IPC operations go through `PathValidator`
- Use `showConfirmPrompt()`/`showAlertPrompt()` from `stores/windowPrompt`, never `confirm()`/`alert()`
- Components subscribe to stores via `useStoreValue`/`useStoreSelector`; clean up listeners/timers in `useEffect` cleanup
- No comments in code unless explicitly requested

## File Structure

```
src-tauri/src/
  main.rs              # Tauri app entry, command registration
  bootstrap.rs         # App initialization
  session/
    mod.rs              # SessionManager (central state coordinator)
    ipc.rs              # Extension host IPC handler + path validation
    extensions.rs       # Extension lifecycle, VSIX extraction
    workspace.rs        # Workspace folder management
  extension_host/
    manager.rs          # Process lifecycle + crash recovery
    nng_ipc.rs          # NNG IPC with spawn_blocking
    nng_manager.rs      # NNG connection manager
    sandbox.rs          # Deny-by-default sandboxing
    path_validator.rs   # Path validation + traversal prevention
    secrets.rs          # SecretStorage with OS keyring
  lsp/
    client.rs           # LSP client (tokio::sync::Mutex)
    manager.rs          # LSP manager
    pool.rs             # LSP connection pool
  commands/             # Tauri command handlers (sync, std::sync::Mutex OK)

extension-host/src/
  main.ts               # Extension host entry point
  nng-ipc.ts            # NNG IPC with worker thread
  bridge.ts             # Request/response handlers (18+ providers)
  api/languages.ts       # Language provider registry
  extensions/manager.ts  # Extension lifecycle

src/
  app/                  # Next.js App Router (layout.tsx, page.tsx, globals.css)
  app.css               # Global styles + CSS custom properties
  components/           # React components (AppShell.tsx root + co-located CSS)
  stores/               # Zustand-backed stores
  lib/                  # Shared logic (app-shell, command-dispatcher, contracts, store.ts, hooks.ts)
```

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
