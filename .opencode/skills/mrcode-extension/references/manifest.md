# Extension Manifest Reference

`package.json` is read by both the Rust host (`src-tauri/src/session/extensions.rs`) and the
Node extension host (`extension-host/src/extensions/manager.ts`).

## Required / Important Fields

| Field | Notes |
|-------|-------|
| `name` | Lowercase alphanumeric + `-` only (validated by Rust). |
| `publisher` | Free-form string, used in `id = publisher.name`. |
| `displayName` | Shown in the Extensions menu when present (`InstalledExtension.displayName`). |
| `description` | Shown in the Extensions menu. |
| `version` | Semver; must match `extension.vsixmanifest` Version. |
| `engines.vscode` | Compatibility range. Shim version is `1.93.0`; `^1.90.0` or `^1.85.0` is safe. |
| `main` | Relative path to the compiled CJS entry point, e.g. `./dist/extension.js`. |
| `activationEvents` | Array of event strings. Include `onCommand:<id>` for every contributed command. |
| `categories` | e.g. `["Other"]`, `["Programming Languages"]`, `["Debuggers"]`. |
| `license` | e.g. `MIT`; include a `LICENSE` file. |
| `icon` | Optional PNG relative path. |

Do not put unknown top-level fields needed at runtime; the Rust `ExtensionManifest` struct
only deserializes the fields it knows (others are ignored).

## Activation Events

Supported by `extension-host/src/extensions/activation.ts`:

- `*` — activate immediately when the extension host loads enabled extensions.
- `onStartupFinished` — activate after startup completes.
- `onCommand:<commandId>` — activate when the command is executed.
- `onView:<viewId>` — activate when the view becomes visible.
- `onLanguage:<languageId>` — activate when a document of that language is opened.
- `onDebug`, `onDebugInitialConfigurations`, `onDebugDynamicConfigurations`, `onDebugResolve`
- `onWebviewPanel:<viewType>`, `onCustomEditor:<viewType>`, `onNotebook:<type>`
- `workspaceContains:<glob>` — activate when a workspace file matches.

Enabling an extension (`session_load_extension` / Enable button) activates it immediately via
`activate-extension`, so contributed commands work without waiting for an event.

## Supported `contributes`

Parsed into `ExtensionContributes` (`src-tauri/src/session/contributions.rs`):

- `commands` — `{ "command": "id", "title": "...", "category": "...", "enablement": "..." }`.
  Registered in the Rust `CommandRegistry` when the extension is enabled and shown in the
  Command Palette.
- `keybindings` — `{ "command", "key", "mac", "linux", "win", "when", "args" }`.
- `menus` — map of menu location (`commandPalette`, `explorer/context`, `view/title`, ...) to
  `{ "command", "when", "group", "alt" }`.
- `configuration` — `{ "title", "properties": { "<key>": { "type", "default", "description",
  "markdownDescription", "enum", "enumDescriptions", "minimum", "maximum", "items", "scope" } } }`.
  MRCode renders one Settings tab per installed extension from this schema; every setting must be
  declared here with a description and default. See `references/settings.md`.
- `languages` — language contribution (`id`, `extensions`, `filenames`, `aliases`, ...).
- `grammars`, `snippets`, `themes`, `iconThemes`.
- `viewsContainers` — `{ "activitybar": [{ "id", "title", "icon" }] }` containers are
  registered in the Activity Bar. Each container key maps to a list of views.
- `views` — map of view container id to `[{ "id", "name", "type": "webview" | "tree",
  "when", "icon", "contextualTitle" }]`. `webview` views use
  `window.registerWebviewViewProvider`; omit `type` (or use `tree`) for tree views.
- `viewsWelcome`, `terminalProfiles`, `debuggers`, `breakpoints`.
- `debuggers` entries (`type`, `label`, `program`, `runtime`, `languages`, ...).

Not read from the manifest at runtime: arbitrary custom contribution keys. Use commands,
terminals, status bar items (`window.createStatusBarItem`), webviews, or tree views for UI.

## VSIX Manifest Matching

When packaging with `vsce package`, `extension.vsixmanifest` is generated from `package.json`.
Rust verifies:

- `Identity/@Id` equals `package.json` `name`
- `Identity/@Publisher` equals `package.json` `publisher`
- `Identity/@Version` equals `package.json` `version`

Mismatches abort installation (`Package name/publisher/version mismatch`). `MRCODE_SKIP_VSX_VERIFY=1`
bypasses this check for local debugging only.
