---
name: mrcode-extension
description: Create, package, install, and enable extensions for MRCode (dscode). Use when building a new extension, editing package.json contributions or activation events, bundling extension TypeScript with esbuild, packaging a VSIX with @vscode/vsce, installing a local VSIX, or debugging why an extension is missing or inactive in the Extensions menu.
---

# MRCode Extension Development

MRCode (the `dscode` app) runs VS Code-compatible extensions in a Node.js extension host
(`extension-host/`) and installs them from `.vsix` packages into its own extensions directory.

## Workflow

1. **Scaffold** — copy `assets/template/` or run the generator:
   ```bash
   node .opencode/skills/mrcode-extension/scripts/create-extension.mjs \
     examples/my-extension \
     --name my-extension --publisher mrcode \
     --display-name "My Extension" --description "What it does"
   ```
2. **Manifest** — edit `package.json`. Required fields are `name` (lowercase letters, digits,
   `-` only), `publisher`, `version` (semver), `engines.vscode` (must be `<= 1.93.0`), and
   `main`. Declare `contributes` and matching `activationEvents`. Declare every configurable value
   under `contributes.configuration` with `type`, `default`, and `description` (plus `enum` /
   `enumDescriptions`, `minimum` / `maximum`, or `items` as needed) so MRCode's per-extension
   Settings tab can render it. See `references/manifest.md` and `references/settings.md`.
3. **Code** — implement `activate(context)` / `deactivate()` in `src/extension.ts`, importing
   `vscode`. Push every disposable to `context.subscriptions`. Use only APIs supported by the
   shim; see `references/api-shim.md` and `extension-host/src/api/vscode.ts`.
4. **Build** — `npm install && npm run build`. `build.mjs` bundles to CommonJS
   (`dist/extension.js`, `platform: node`, `external: ['vscode']`). Run `npm run typecheck`.
5. **Package** — `npm run package` produces `<name>-<version>.vsix` via `vsce package`.
   The VSIX must contain `extension/package.json` and `extension.vsixmanifest` whose
   `Publisher`, `Id`, and `Version` match `package.json`, otherwise installation fails.
6. **Install** — in the app: Extensions → Installed → **Install from VSIX...**, or unzip the
   VSIX's `extension/` folder into `~/.mrcode/extensions/<publisher>.<name>/`
   (override root with `MRCODE_EXTENSIONS_DIR`). See `references/packaging-and-install.md`.
7. **Enable** — installed extensions start disabled. Click **Enable** in Extensions → Installed
   (or put `"<publisher>.<name>": true` in `~/.mrcode/storage/extensions-enabled.json`).
   Enabling activates the extension and registers its contributed commands/keybindings/menus.
8. **Verify** — restart or reopen Extensions: the extension appears under its `displayName`
   with `Active` status, and its commands are in the Command Palette (`Ctrl+Shift+P`).

## Critical Rules

- Install directory name MUST equal `<publisher>.<name>`; the app scans
  `~/.mrcode/extensions/*/package.json`.
- `verify_vsix_manifest` compares `package.json` with `extension.vsixmanifest`
  (`Publisher`, `Id`/name, `Version`). Do not hand-edit one without the other.
- `engines.vscode` above `1.93.0` logs an incompatibility warning (shim version is `1.93.0`).
- The extension host is Node.js, so Node built-ins work; keep the bundle self-contained
  (or ship `node_modules`) and never bundle the `vscode` module.
- `contributes.viewsContainers.activitybar` + `views` type `webview` are supported; use
  standard `window.registerWebviewViewProvider` for sidebar views and `createWebviewPanel` for
  panels. See `references/webviews.md`; keep extensions standard so they work in VS Code too.
- `showQuickPick` with string items returns the picked string; with object items returns the
  picked object. Always handle `undefined` (user cancelled).
- No comments in app source code per project conventions; extension sources follow the same
  minimal style where practical.
- Release notes must stay in sync: when changing an extension or bumping its version, update `extensions/<name>/CHANGELOG.md`, root `CHANGELOG.md`, and `documentation/docs/changelog.md` (accurate versions, never lagging behind).
- Every setting shown to users must be declared in `contributes.configuration` with a description
  and default; hidden `getConfiguration` keys are not acceptable because Settings is generated from
  the manifest. Do not add per-extension settings branches to core UI. See `references/settings.md`.

## References

- `references/manifest.md` — manifest fields, activation events, supported contributions.
- `references/settings.md` — extension settings schema, UI controls, namespaces, change handling.
- `references/api-shim.md` — available `vscode` APIs and common patterns.
- `references/webviews.md` — Sidebar webviews, webview panels, CSP/resources, VS Code compatibility.
- `references/packaging-and-install.md` — build, VSIX validation, install paths, state files,
  troubleshooting.
- `scripts/create-extension.mjs` — scaffolds a new extension from `assets/template/`.
