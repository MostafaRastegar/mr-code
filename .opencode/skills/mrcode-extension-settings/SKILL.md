---
name: mrcode-extension-settings
description: Add or change settings for MRCode extensions so they appear with descriptions and controls in Settings. Use when adding a setting, adding a new extension, fixing hidden settings from settings.json, or working on the per-extension Settings UI in MRCode/VS Code.
---

# MRCode Extension Settings

Every extension setting must be discoverable in **Settings** under that extension's own tab.
MRCode renders these tabs from `contributes.configuration` in each installed extension's
`package.json`; there are no hand-written per-extension settings screens in core.

## Rules

1. Declare every setting in `contributes.configuration.properties` with `type`, `default`, and a
   non-empty `description` (or `markdownDescription`).
2. For enum choices add `enum` and `enumDescriptions`; for numeric limits add `minimum`/`maximum`;
   for string arrays add `items: { "type": "string" }`.
3. Give the configuration a `title` so the extension tab has a clear name.
4. Use the extension's own namespace (for example `mrcode.python.*` or `mrc-agent.*`); never read
   or write another extension's legacy namespace.
5. Read values with `vscode.workspace.getConfiguration(section).get(key, fallback)` using the same
   default as the manifest, and handle `onDidChangeConfiguration` with `affectsConfiguration`.
6. Keep extensions standard so the same VSIX works in VS Code; the manifest schema is standard
   VS Code configuration.
7. Repackage/reinstall the VSIX after changing `package.json` so the Settings UI sees the new
   schema.

## Workflow

1. Add metadata to `extensions/<name>/package.json` under `contributes.configuration`.
2. Update extension code to read the key and respond to changes.
3. Update `.opencode/skills/mrcode-extension/references/settings.md` if the contract changes.
4. Verify:
   ```bash
   npx vitest run src/lib/extension-settings.test.ts src/lib/extension-manifests.test.ts
   npx tsc --noEmit
   cd src-tauri && cargo check
   ```
5. Build and package the extension; in the app open Settings and confirm the extension tab shows
   the control, description, default, and Save applies the value.

See `.opencode/skills/mrcode-extension/references/settings.md` for the full schema reference and
the core UI implementation path.
