# Optimization Plan: src-tauri

**Status:** Implemented
**Date:** 2026-12-21
**Completed:** 2026-12-21
**Scope decision (user-approved):**
- Full sweep of `src-tauri/*` including P2 (structural cleanup).
- IPC/event contract changes are allowed (frontend will be updated accordingly).
- Changes to `crates/*` are allowed where required (e.g. `PathValidator`).

**Relevant skills used for review:**
- `rust-best-practices` (installed, Apollo handbook) — error handling, cloning, performance lints.
- `tauri-v2` (installed) — Tauri 2 command/state/IPC rules.
- `ponytail` (installed) — minimal-change bias, no speculative abstractions.
- `find-skills` search was run for extra Rust performance skills; results were low-install / unknown-source, so only installed skills were used.

---

## Phase 1 — Logic, Security & Concurrency Bugs (P0)

### `session/ipc.rs`
- [x] `start_pending_request_cleanup`: store `Instant` per pending request, purge by real deadline (`STALE_REQUEST_TIMEOUT_SECS` is currently declared but unused). Current logic purges **all** entries once count > 100, including fresh ones; stale entries under 100 live forever.
- [x] Add timeouts to `window-show-message-with-actions`, `window-show-quick-pick`, `window-show-input-box` awaits so handlers don't hang forever if the frontend never replies.
- [x] `cleanup_stale_sockets`: only delete genuinely stale `mrcode-*.sock` files (currently deletes all sockets of any running instance in `/tmp`).
- [x] Unknown request types must return a `NotSupported` error instead of silently returning `{"success": true}`.
- [x] `fsWriteFile` must error on invalid byte array entries instead of silently dropping them via `filter_map`.

### `session/documents.rs`
- [x] Validate `open_text_document` / `persist_document` paths through `PathValidator` (extension host can currently read/write arbitrary paths).
- [x] Propagate real read errors in `open_text_document` (currently `unwrap_or_default` returns an empty document for missing files).
- [x] Move file I/O to `spawn_blocking` with timeout.
- [x] Cache snippet regexes (`OnceLock`/`LazyLock`) — `snippet_to_plain` compiles 2 regexes per call.
- [x] `apply_text_edits`: build line offsets once (currently `O(E × N)`).
- [x] Slim down `DocumentChanged` event (see Contract Changes).

### `commands/search_ops.rs`
- [x] Rewrite `replace_in_files`: replace strictly by line/column range, end→start. Current code does a global `String::replace` of match text per match across the whole file (corrupts unrelated text), ignores `_search_query`, misses multiple matches per line, and silently skips files beyond `max_results`.
- [x] Actually apply `include_pattern` (currently a no-op) and `exclude_pattern` (currently substring match) using `globset`.
- [x] Fix `whole_word` + `use_regex` interaction.
- [x] Use `entry.file_type()` instead of `path.is_file()` per entry; enable parallel walking (`build_parallel`).

### `commands/filesystem_ops.rs` + `commands/secrets_ops.rs`
- [x] Route all `fs_*` commands through `PathValidator` (currently bypasses it) and move `std::fs` calls to `spawn_blocking`.
- [x] Add file-size caps and consistent error codes (align with session's `fsReadFile`).
- [x] Run keyring operations (`secret_get/store/delete/has`) in `spawn_blocking`.

### `session/workspace.rs` + crates
- [x] Add `remove_workspace_folder(path)` to `PathValidator` in `crates/mrcode-extension-host` and call it from `remove_workspace_folder` (removed folders are currently still accessible).
- [x] Move `find_workspace_files` / `find_workspace_text` to `spawn_blocking`.
- [x] Fix text-search match columns: currently byte offsets are returned as character columns (breaks with UTF-8).
- [x] Use `grep-searcher` for large text searches; index file decorations by URI instead of linear scan.

### `session/mod.rs` + `bootstrap.rs` + `main.rs`
- [x] Fix lost-wakeup race in `initialize`: `Notify::notify_waiters()` drops the signal if it fires before the waiter is polled → 30s timeout. Use `notify_one`/stored flag or oneshot; make concurrent `initialize` atomic via `OnceCell::get_or_try_init`.
- [x] Remove the outer `Arc<RwLock<SessionManager>>` (nothing ever takes a write lock on it) → use `Arc<SessionManager>` directly; removes pointless locking and the read lock held across full initialization.
- [x] Make shutdown idempotent: cancel cleanup tasks, drop pending senders, close watchers/sockets; guard against double shutdown from window-destroy + app-exit paths.
- [x] Replace `block_on(manager.shutdown())` in `RunEvent::Exit` with the `ExitRequested` + `prevent_exit` async pattern.

### `agent/mod.rs`
- [x] `stop_server`: take `RunningProcess` out of the lock, release the mutex, then `kill/wait` (currently holds the async mutex across both awaits, blocking status/API/health).
- [x] SSE loop: byte-buffered line splitting (current `String::from_utf8_lossy` per chunk corrupts UTF-8 split across chunks), bounded buffer, replace `buffer.drain(..=i)` O(n²) scanning, share the manager's `reqwest::Client` instead of a new one per SSE connection.
- [x] Make `agent://permission-resolved` emission idempotent (duplicate emissions happen from both SSE and `respond_permission`).
- [x] Collapse the repeated error-status `AgentStatus {..}` boilerplate into one helper.

### `session/configuration.rs`
- [x] Atomic settings write: write temp file + rename; roll back in-memory state if disk write fails (currently memory mutates even when save fails).

### `marketplace/mod.rs`
- [x] Add timeouts to `HTTP_CLIENT`.
- [x] Stream VSIX download to file instead of buffering it fully in memory; add a size cap.
- [x] Clean up the temp directory (current `temp_dir.keep()` leaks the temp dir; only the `.vsix` file gets removed).

---

## Phase 2 — Hot-Path Performance (P1)

- [x] `monitoring/resource_monitor.rs`: persistent `System` in state (new `System::new()` per call gives bogus CPU%), lock `extension_host_pid` once per call, cache CPU count, run in `spawn_blocking` from an async command.
- [x] `logging.rs`: switch file appender to `tracing_appender::non_blocking` and hold the worker guard for the app lifetime.
- [x] `session/extensions.rs`:
  - Parallelize `get_extension_tree_children` with bounded concurrency (`buffer_unordered`/`try_join_all`) — N+1 sequential IPC awaits today. IPC layer already supports concurrency (message-id + oneshot), so no extension-host TS change needed.
  - Canonicalize install path once before the zip loop; reduce repeated archive opens.
  - Move recursive deletes to `spawn_blocking`; clean up partial installs on failure.
- [x] `session/ipc.rs`:
  - Output channel: `VecDeque` ring buffer instead of `Vec::drain(0..excess)` per append; consider batching emitted events.
  - `fsReadDirectory`: use `entry.file_type()` once per entry (currently multiple `is_file/is_dir/is_symlink` stat calls per entry).
  - Watchers: bounded queue + debounce/coalescing instead of `tokio::spawn` per path event; match globs against workspace-relative paths.
- [x] `watcher.rs`: shared watcher strategy (one OS watcher per workspace root + subscriber map) or at minimum debounce; currently one OS watcher per open file.
- [x] Registries (`textdocument_registry`, `language_features_registry`, `status_bar_registry`, …): release locks before `emit`, remove unnecessary clones, dedupe with shared helpers.
- [x] `commands/file_ops.rs`: route `read_directory_tree` / `search_files` roots through the validator; use ignore rules consistently.
  - Note: `search_files` now uses the `ignore` walker; `read_directory_tree` keeps its explicit hidden/node_modules/target filters (root is validated).

---

## Phase 3 — Structural Cleanup (P2)

- [x] Remove unused/dead code (e.g. `LogEntry`/`log()` if unused) and needless `unwrap/expect`.
- [x] Deduplicate provider construction in `session/ipc_providers.rs`.
- [x] Run `cargo clippy` and fix perf warnings (`redundant_clone`, `needless_collect`, …).
- [x] Project rule: no new comments in code unless explicitly requested.

---

## Applied Contract Changes (frontend updated in the same pass)

1. **Binary files** — `fs_read_file` returns a base64 string and `fs_write_file` accepts a base64 string, with 50MB read / 100MB write caps. Updated `src/lib/filesystem.ts`.
2. **`DocumentChanged`** — emits `path` + `version` only (no full document content). Updated `src/stores/session.ts` (refreshes open documents via `read_file` if needed). `src/lib/textdocument.ts` consumes the separate `text-document-changed` event and needed no change.
3. **`replace_in_files`** — returns `{ filesModified, matchesReplaced }`. Updated `src/components/SearchView.tsx`.

## Crates Changes

- `crates/mrcode-extension-host`: add `remove_workspace_folder(path)` to `PathValidator` (+ unit tests).
- No other crates changes unless directly required by the fixes above.

---

## Verification Results

- `cd src-tauri && cargo check` — pass (0 errors)
- `cd src-tauri && cargo test` — pass (35 unit + 6 integration tests)
- `cd src-tauri && cargo clippy --all-targets -- -D clippy::perf` — pass (exit 0)
- `cd crates/mrcode-extension-host && cargo test` — pass (67 + 39 tests, including `test_remove_workspace_folder_revokes_access`)
- `npx tsc --noEmit` — pass
- `npm run build` — pass
- `cd extension-host && npx tsc --noEmit` — pass

## Tests Added

- `commands/search_ops::tests`: multi-match per line, surrounding-text preservation, unicode + whole-word, character columns, include/exclude globs, regex + whole-word.
- `session/documents::tests`: multiple edits + unicode, CRLF/EOL handling, snippet placeholder/tabstop stripping.
- `agent::tests`: SSE UTF-8 split across chunks, partial lines, invalid/blank data.
- `session/ipc::tests`: stale pending-request expiry (fresh survives, stale removed), I/O error classification.
- `crates/mrcode-extension-host::path_validator::tests`: workspace folder removal revokes access.
- `session/configuration::tests`: rollback on failed save, atomic replace without leftover temp file.

## Implementation Notes / Deviations

- `watcher.rs`: implemented debounce (100ms) on the per-file watcher rather than replacing it with a single shared OS watcher (the plan allowed "shared watcher or at minimum debounce").
- `session/extensions.rs`: tree children parallelized via bounded `JoinSet` (max 16 concurrent) with order preserved; the zip archive is opened once and reused for manifest read, extraction, and verification.
- `session/workspace.rs`: text search uses `grep-searcher` with `RegexMatcher` and character-based columns.
- Dead-code cleanup removed `LogEntry`/`log()`, `LogLevel` helpers, and unused `validate_document_path`; some pre-existing unused registry APIs still produce dead-code warnings and were left untouched to avoid unrelated API removal.
- `src-tauri/Cargo.toml` gained direct dependency `base64 = "0.22"`.
