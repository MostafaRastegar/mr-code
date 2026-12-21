# MRCode Agent Integration Plan (OpenCode)

## Decisions

- **Transport:** Rust bridge using `reqwest` + SSE. Frontend communicates only through Tauri IPC (`invoke` / `listen`).
- **OpenCode binary (MVP):** Detect a system-installed `opencode` (plus configured path / `OPENCODE_BINARY`). Do not bundle a sidecar yet.
- **UI placement:** New built-in `agent` Activity Bar item with a dedicated lazy-loaded Agent view in the Sidebar.
- **Protocol target:** Validate against locally installed OpenCode (`v2.6.4`) and its actual HTTP/SSE protocol before implementing handlers.

## Non-goals / Reuse Existing Systems

Do not reimplement features already present:

- File operations: `src-tauri/src/commands/filesystem_ops.rs`, `file_ops.rs`
- Git: `src-tauri/src/commands/git_ops.rs` (`git2`)
- Terminal PTY: `crates/mrcode-terminal` (`portable-pty`) and `terminal_ops.rs`
- Workspace/session state: `src-tauri/src/session/`
- Diff UI: `src/components/DiffViewer.tsx`, `src/components/DiffViewerOverlay.tsx`
- Editor state: `src/stores/editor.ts`
- Tauri command registration: `src-tauri/src/main.rs`
- Tauri state setup: `src-tauri/src/bootstrap.rs`

## Architecture

```text
AgentView / src/stores/agent.ts (Next.js + React + Zustand)
        | invoke / listen
        v
src-tauri/src/commands/agent_ops.rs
src-tauri/src/agent/
  |- detect.rs       binary detection (settings path, OPENCODE_BINARY, PATH), version check
  |- supervisor.rs   on-demand spawn, loopback binding, free port, health, restart, shutdown
  |- client.rs       HTTP client (reqwest)
  |- sse.rs          SSE connection, reconnect/backoff, event parsing
  |- protocol.rs     request/response/event structs
  |- permissions.rs  pending permission requests and user decisions
        | HTTP/SSE over 127.0.0.1
        v
opencode serve (system installed)
```

## Phases

### Phase 1: Rust foundation and process lifecycle

- Add `src-tauri/src/agent/` modules (`detect`, `supervisor`, `client`, `sse`, `protocol`, `permissions`).
- Detection order: configured path in MRCode settings -> `OPENCODE_BINARY` env -> PATH lookup (cross-platform, including Windows `.cmd`/`.exe` handling).
- Validate `opencode --version` and target protocol compatibility before exposing Agent as ready.
- On-demand startup only when Agent is opened or first prompt is sent.
- Bind OpenCode server to `127.0.0.1` on an available port.
- Capture stdout/stderr into MRCode logs.
- Add safe restart with backoff and readiness probing; confirm actual endpoint/schema rather than assuming `/health`.
- Manage state in `bootstrap.rs` using `tokio::sync::Mutex` or channels; never hold a `std` lock across async awaits.
- Register shutdown in the existing main-window close hook so no orphan process remains.
- Do not add `tauri-plugin-shell` or new capabilities for custom app commands.

### Phase 2: Tauri commands, events, and protocol contracts

- Add thin command wrappers in `src-tauri/src/commands/agent_ops.rs`.
- Register commands in `src-tauri/src/main.rs` invoke handler.
- Suggested commands:
  - `agent_get_status` / `agent_detect`
  - `agent_start_server` / `agent_stop_server`
  - `agent_list_sessions` / `agent_create_session`
  - `agent_send_prompt` / `agent_abort_session`
  - `agent_respond_permission`
  - `agent_set_mode` (Plan/Build mapped to native OpenCode agent/permissions)
- Suggested events:
  - `agent://status`
  - `agent://event`
  - `agent://permission`
- Define matching Rust serde types and TypeScript interfaces.
- Implement actual OpenCode HTTP/SSE route mapping from the installed protocol (do not copy guessed API names from `docs/full-feature.md`).

### Phase 3: Frontend core

- Add `src/lib/agent/controller.ts` singleton:
  - listen to Tauri agent events
  - batch/throttle streaming deltas outside React render state
  - reconnect/resync via session/message APIs
  - clean up listeners on dispose
- Add `src/stores/agent.ts` using existing `writable` adapter with fine-grained selectors:
  - server status, version, binary path, error state
  - sessions and active session
  - messages/timeline keyed by message/part
  - streaming delta buffer projection
  - pending permission requests
  - selected agent/mode/model
- Add built-in `agent` activity item:
  - Rust `ActivityBarRegistry` built-in item
  - Browser mock entry in `src/lib/tauri.ts`
  - `activity-store.ts` type extension
- Add lazy `AgentView` in `Sidebar.tsx` (with error boundary + Suspense).
- Build Agent UI components + co-located CSS:
  - `AgentView` layout/header/session selector
  - session list/create/switch
  - message timeline with virtualization for long histories
  - streaming assistant output
  - tool-call cards/status
  - composer with prompt input, mode/agent selector, send/stop
  - unavailable/setup guidance when binary is missing
- Add Agent commands to command palette/registry as appropriate.
- Keep all overlay/heavy UI lazy-loaded to preserve low RAM/CPU.

### Phase 4: Permissions and Diff approval

- Reuse `DiffViewer` / `DiffViewerOverlay` for proposed edits; do not add a new diff library.
- Render permission cards for edit/execute/read actions from actual OpenCode permission events:
  - edit: show file path + diff + approve once / always for workspace or session / reject
  - execute: show exact command + approve once / always / reject
  - read: allow or notify according to policy
- Wire card decisions to backend command `agent_respond_permission`.
- Persist "always" decisions with clear scope and provide revocation path in settings/audit UI.
- Keep a simple audit trail of permission requests and resolutions.
- After approved agent changes:
  - refresh affected open editor models from disk
  - detect/guard dirty buffers (warn or conflict resolution; never silently overwrite local unsaved edits)
  - refresh workspace tree and Git status/view
  - use existing watchers/commands instead of shelling out to `git`

### Phase 5: Sessions and Plan/Build

- Treat OpenCode server as source of truth for sessions; frontend store is a cache/projection.
- Resync messages/sessions after reconnect or server restart.
- Map Plan/Build to OpenCode's native agent and permission mode; verify exact payload fields against installed protocol before coding.
- Show clear errors for missing binary, incompatible version, connection failure, provider/model setup.
- Provide short onboarding guidance pointing users to configure providers in OpenCode.

### Phase 6: Tests and verification

- Rust unit tests:
  - binary detection/version parsing/error states
  - SSE frame parsing and reconnect behavior
  - protocol serde round-trips
  - permission request queue/resolution
  - supervisor port/process lifecycle (where mockable)
- Frontend tests:
  - agent store updates/selectors
  - controller event batching/reconnect/resync
  - protocol mapping edge cases
- Manual integration with local `opencode serve` (`v2.6.4`):
  - streamed prompt response
  - session switch/create/abort
  - edit permission diff + approval/rejection
  - workspace/editor/Git refresh after change
  - process cleanup on app close
  - Agent idle does not start OpenCode process or consume resources
- Required checks:
  - `npx tsc --noEmit`
  - `npm run build`
  - `npx vitest run`
  - `npm run lint`
  - `cd extension-host && npx tsc --noEmit`
  - `cd src-tauri && cargo check`

## Acceptance Criteria (MVP)

- Agent starts OpenCode on demand and reports status in UI.
- User can select the MRCode workspace, create/switch a session, send a prompt, see streamed response and tool events, and abort a run.
- Edit/execute permissions show contextual cards (Diff for edits), support once/always/reject, and reply to OpenCode correctly.
- After approved edits, open editors/workspace/Git stay consistent without losing unsaved local changes.
- Closing the app/window terminates the spawned OpenCode process.
- All existing frontend/Rust checks pass and no existing file/terminal/git/diff feature is duplicated or regressed.
