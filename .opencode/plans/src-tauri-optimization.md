# Optimization Plan: src-tauri

**Status:** Approved, not yet implemented
**Date:** 2026-12-21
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
- [ ] `start_pending_request_cleanup`: store `Instant` per pending request, purge by real deadline (`STALE_REQUEST_TIMEOUT_SECS` is currently declared but unused). Current logic purges **all** entries once count > 100, including fresh ones; stale entries under 100 live forever.
- [ ] Add timeouts to `window-show-message-with-actions`, `window-show-quick-pick`, `window-show-input-box` awaits so handlers don't hang forever if the frontend never replies.
- [ ] `cleanup_stale_sockets`: only delete genuinely stale `mrcode-*.sock` files (currently deletes all sockets of any running instance in `/tmp`).
- [ ] Unknown request types must return a `NotSupported` error instead of silently returning `{"success": true}`.
- [ ] `fsWriteFile` must error on invalid byte array entries instead of silently dropping them via `filter_map`.

### `session/documents.rs`
- [ ] Validate `open_text_document` / `persist_document` paths through `PathValidator` (extension host can currently read/write arbitrary paths).
- [ ] Propagate real read errors in `open_text_document` (currently `unwrap_or_default` returns an empty document for missing files).
- [ ] Move file I/O to `spawn_blocking` with timeout.
- [ ] Cache snippet regexes (`OnceLock`/`LazyLock`) — `snippet_to_plain` compiles 2 regexes per call.
- [ ] `apply_text_edits`: build line offsets once (currently `O(E × N)`).
- [ ] Slim down `DocumentChanged` event (see Contract Changes).

### `commands/search_ops.rs`
- [ ] Rewrite `replace_in_files`: replace strictly by line/column range, end→start. Current code does a global `String::replace` of match text per match across the whole file (corrupts unrelated text), ignores `_search_query`, misses multiple matches per line, and silently skips files beyond `max_results`.
- [ ] Actually apply `include_pattern` (currently a no-op) and `exclude_pattern` (currently substring match) using `globset`.
- [ ] Fix `whole_word` + `use_regex` interaction.
- [ ] Use `entry.file_type()` instead of `path.is_file()` per entry; enable parallel walking (`build_parallel`).

### `commands/filesystem_ops.rs` + `commands/secrets_ops.rs`
- [ ] Route all `fs_*` commands through `PathValidator` (currently bypasses it) and move `std::fs` calls to `spawn_blocking`.
- [ ] Add file-size caps and consistent error codes (align with session's `fsReadFile`).
- [ ] Run keyring operations (`secret_get/store/delete/has`) in `spawn_blocking`.

### `session/workspace.rs` + crates
- [ ] Add `remove_workspace_folder(path)` to `PathValidator` in `crates/mrcode-extension-host` and call it from `remove_workspace_folder` (removed folders are currently still accessible).
- [ ] Move `find_workspace_files` / `find_workspace_text` to `spawn_blocking`.
- [ ] Fix text-search match columns: currently byte offsets are returned as character columns (breaks with UTF-8).
- [ ] Use `grep-searcher` for large text searches; index file decorations by URI instead of linear scan.

### `session/mod.rs` + `bootstrap.rs` + `main.rs`
- [ ] Fix lost-wakeup race in `initialize`: `Notify::notify_waiters()` drops the signal if it fires before the waiter is polled → 30s timeout. Use `notify_one`/stored flag or oneshot; make concurrent `initialize` atomic via `OnceCell::get_or_try_init`.
- [ ] Remove the outer `Arc<RwLock<SessionManager>>` (nothing ever takes a write lock on it) → use `Arc<SessionManager>` directly; removes pointless locking and the read lock held across full initialization.
- [ ] Make shutdown idempotent: cancel cleanup tasks, drop pending senders, close watchers/sockets; guard against double shutdown from window-destroy + app-exit paths.
- [ ] Replace `block_on(manager.shutdown())` in `RunEvent::Exit` with the `ExitRequested` + `prevent_exit` async pattern.

### `agent/mod.rs`
- [ ] `stop_server`: take `RunningProcess` out of the lock, release the mutex, then `kill/wait` (currently holds the async mutex across both awaits, blocking status/API/health).
- [ ] SSE loop: byte-buffered line splitting (current `String::from_utf8_lossy` per chunk corrupts UTF-8 split across chunks), bounded buffer, replace `buffer.drain(..=i)` O(n²) scanning, share the manager's `reqwest::Client` instead of a new one per SSE connection.
- [ ] Make `agent://permission-resolved` emission idempotent (duplicate emissions happen from both SSE and `respond_permission`).
- [ ] Collapse the repeated error-status `AgentStatus {..}` boilerplate into one helper.

### `session/configuration.rs`
- [ ] Atomic settings write: write temp file + rename; roll back in-memory state if disk write fails (currently memory mutates even when save fails).

### `marketplace/mod.rs`
- [ ] Add timeouts to `HTTP_CLIENT`.
- [ ] Stream VSIX download to file instead of buffering it fully in memory; add a size cap.
- [ ] Clean up the temp directory (current `temp_dir.keep()` leaks the temp dir; only the `.vsix` file gets removed).

---

## Phase 2 — Hot-Path Performance (P1)

- [ ] `monitoring/resource_monitor.rs`: persistent `System` in state (new `System::new()` per call gives bogus CPU%), lock `extension_host_pid` once per call, cache CPU count, run in `spawn_blocking` from an async command.
- [ ] `logging.rs`: switch file appender to `tracing_appender::non_blocking` and hold the worker guard for the app lifetime.
- [ ] `session/extensions.rs`:
  - Parallelize `get_extension_tree_children` with bounded concurrency (`buffer_unordered`/`try_join_all`) — N+1 sequential IPC awaits today. IPC layer already supports concurrency (message-id + oneshot), so no extension-host TS change needed.
  - Canonicalize install path once before the zip loop; reduce repeated archive opens.
  - Move recursive deletes to `spawn_blocking`; clean up partial installs on failure.
- [ ] `session/ipc.rs`:
  - Output channel: `VecDeque` ring buffer instead of `Vec::drain(0..excess)` per append; consider batching emitted events.
  - `fsReadDirectory`: use `entry.file_type()` once per entry (currently multiple `is_file/is_dir/is_symlink` stat calls per entry).
  - Watchers: bounded queue + debounce/coalescing instead of `tokio::spawn` per path event; match globs against workspace-relative paths.
- [ ] `watcher.rs`: shared watcher strategy (one OS watcher per workspace root + subscriber map) or at minimum debounce; currently one OS watcher per open file.
- [ ] Registries (`textdocument_registry`, `language_features_registry`, `status_bar_registry`, …): release locks before `emit`, remove unnecessary clones, dedupe with shared helpers.
- [ ] `commands/file_ops.rs`: route `read_directory_tree` / `search_files` roots through the validator; use ignore rules consistently.

---

## Phase 3 — Structural Cleanup (P2)

- [ ] Remove unused/dead code (e.g. `LogEntry`/`log()` if unused) and needless `unwrap/expect`.
- [ ] Deduplicate provider construction in `session/ipc_providers.rs`.
- [ ] Run `cargo clippy` and fix perf warnings (`redundant_clone`, `needless_collect`, …).
- [ ] Project rule: no new comments in code unless explicitly requested.

---

## Allowed Contract Changes (frontend updated in the same pass)

1. **Binary files** — `fs_read_file`/`fs_write_file`: replace the JSON `number[]` byte-array contract with an efficient encoding (base64 string or Tauri raw IPC bytes), with size caps and chunked reads for large files. Update `src/lib/filesystem.ts`.
2. **`DocumentChanged`** — emit path + version only (no full document content). Update consumers in `src/stores/session.ts` and `src/lib/textdocument.ts`.
3. **`replace_in_files`** — return structured result (files modified, matches replaced) so the UI shows real outcome.

## Crates Changes

- `crates/mrcode-extension-host`: add `remove_workspace_folder(path)` to `PathValidator` (+ unit tests).
- No other crates changes unless directly required by the fixes above.

---

## Verification (after each phase)

```bash
cd src-tauri && cargo check
cd src-tauri && cargo test
cd src-tauri && cargo clippy --all-targets -- -D clippy::perf   # as far as practical
cd crates/mrcode-extension-host && cargo test
npx tsc --noEmit          # frontend
npm run build             # frontend
```

(extension-host TS is not expected to change in this plan; run `cd extension-host && npx tsc --noEmit` if it ever does.)

## Suggested Test Additions

- `replace_in_files`: multi-match per line, unicode text, no-corruption of surrounding text, correct per-file counts.
- `apply_text_edits`: multiple edits, unicode positions, CRLF/EOL handling.
- SSE parser: UTF-8 split across chunk boundaries, partial lines, oversized buffer.
- Pending-request cleanup: expiry, fresh-request survival, timeout paths.
- `PathValidator`: folder removal actually revokes access.
- `ConfigurationStore`: rollback on failed save; atomic file replacement.
