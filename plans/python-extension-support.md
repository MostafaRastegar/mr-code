# Python Extension Pack Support Plan

Goal: make the Microsoft Python extension pack (`ms-python.python` and its
companions `ms-python.vscode-pylance`, `ms-python.debugpy`,
`ms-python.vscode-python-envs`, plus `ms-python.black-formatter`) install,
activate and work in MRCode.

## Findings

1. Extension activation is stubbed. `ExtensionImpl.activate()` only flips a
   flag and returns a recursive Proxy for `exports`, and
   `ExtensionManager.activateExtension()` returns early for concurrent
   callers. Cross-extension APIs (Python <-> envs <-> Pylance <-> debugpy) are
   never wired.
2. The host API surface is below the advertised engine range. Python requires
   >=1.95, Pylance >=1.107, python-envs >=1.110 while MRCode reports 1.93.
   Missing surfaces include `vscode.lm` tool/MCP APIs (called unconditionally
   during Python activation), `languages.match`,
   `languages.registerDocumentRangeSemanticTokensProvider`,
   `workspace.notebookDocuments` and notebook document events.
3. Document synchronization is incomplete. Only `textDocumentChanged` is
   forwarded to the extension host; open/save/close are dropped, host
   documents are never updated, and `workspace.textDocuments` stays empty.
4. Language provider registration and invocation are disconnected. Frontend
   clients invoke `${providerId}.<method>` through `extension_execute_command`
   but the extension host never registers those commands, while the Rust
   registry keeps its own generated provider ids. Provider metadata (owner,
   selector, legend) is partially lost.
5. Terminal and progress APIs called by extension code are not supported in
   the Rust IPC layer. `createQuickPick` does not support buttons/events needed
   by python-envs. `createLanguageStatusItem` is a stub.
6. Debugging is not wired: debug configuration providers and debug adapter
   descriptor factories are not stored/invoked, the DAP pool only accepts
   pre-registered adapters and the debug toolbar hardcodes Node.
7. Installation/import gaps: importing from VS Code copies directories without
   enabling them, marketplace install does not select platform packages or
   install `extensionPack` members, and VSIX extraction does not preserve
   executable permissions (e.g. `python-env-tools/bin/pet`).

## Phases

### Phase 1 - Real extension activation
- `ExtensionImpl` delegates `activate()` to the owning manager and exposes real
  `isActive`/`exports`; manager deduplicates concurrent activation and returns
  the real exports.
- Activate `extensionDependencies` and `extensionPack` members reliably.
- Expose `extensions.onDidChange` updates.
- Await workspace initial load before activating extensions.

### Phase 2 - API surface needed for activation
- Report engine version compatible with the Python pack (1.110.x) and keep
  Rust `extension_engine_warning` in sync.
- Implement `languages.match`, DocumentSelector matching, range semantic token
  provider registration, `languages.onDidChangeDiagnostics`.
- Add `workspace.notebookDocuments` and notebook document events.
- Add `vscode.lm` tool/MCP/chat API surface with safe behavior.
- Complete output channel options/log properties and QuickPick semantics.

### Phase 3 - Document synchronization
- Forward open/change/save/close from UI/Rust to the extension host with full
  and incremental content in VS Code shapes.
- Maintain real `TextDocument` objects, versions, text, dirty flags and emit
  document events so language clients receive LSP notifications.
- Seed already-open documents on host startup/activation.

### Phase 4 - Language provider dispatch
- Unify provider ids between extension host, Rust and frontend.
- Register per-provider dispatch commands in the extension host and adapt
  arguments/results to VS Code/provider-client shapes.
- Transfer owner, selector, trigger characters and legend metadata; support
  unregister/dispose and range semantic tokens.

### Phase 5 - Terminal, progress, quick pick and status UI
- Implement terminal IPC handlers and streaming events, progress handlers, and
  QuickPick buttons/events with index-based selection mapping.
- Connect language status items where needed.

### Phase 6 - Python runtime and formatting
- Verify `pet`, interpreter selection, workspace environment APIs, settings
  sync/defaults, terminals, run file and black formatter.
- Verify Pylance server launches under the bundled Node runtime.

### Phase 7 - Debugging
- Store debug configuration providers and adapter descriptor factories, invoke
  them from the backend, resolve configurations and register adapters
  dynamically in the DAP pool.
- Update debug UI/toolbar to honor Python/debugpy configurations.

### Phase 8 - Installation and verification
- Import enables extensions; marketplace install selects platform-specific
  VSIX and installs the extension pack; preserve executable permissions.
- Run static scan, TS/Cargo checks, production build and an end-to-end smoke
  test with a Python project.
