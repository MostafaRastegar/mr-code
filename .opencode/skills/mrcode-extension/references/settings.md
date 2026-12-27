# Extension Settings

Every configurable value an extension reads must be declared in `package.json` under
`contributes.configuration`. MRCode builds the **Settings → Extensions** tabs directly from the
installed extension manifests, so undocumented keys cannot be discovered or changed from the UI.

## Required manifest shape

```json
{
  "contributes": {
    "configuration": {
      "title": "My Extension",
      "properties": {
        "my-extension.enabled": {
          "type": "boolean",
          "default": true,
          "description": "Enable the feature."
        },
        "my-extension.mode": {
          "type": "string",
          "enum": ["ask", "auto"],
          "enumDescriptions": ["Ask before acting.", "Act automatically."],
          "default": "ask",
          "description": "How the extension should behave."
        },
        "my-extension.limit": {
          "type": "number",
          "default": 100,
          "minimum": 1,
          "maximum": 1000,
          "description": "Maximum number of items to process."
        },
        "my-extension.paths": {
          "type": "array",
          "items": { "type": "string" },
          "default": [],
          "description": "Additional search paths."
        }
      }
    }
  }
}
```

Use `markdownDescription` instead of `description` when formatting is needed; both are displayed.

## Schema fields rendered by MRCode

| Field | UI behavior |
|-------|-------------|
| `type: "boolean"` | Enable/Disabled checkbox |
| `type: "string"` / `"number"` / `"integer"` | Text or number input; `minimum`/`maximum` constrain numbers |
| `type: "string"` with `enum` | Dropdown; `enumDescriptions` explains each option |
| `type: "array"` with `items.type: "string"` | One entry per line textarea |
| Other arrays/objects | Validated JSON textarea |
| `default` | Shown next to each setting and used by **Reset** |
| `description` / `markdownDescription` | Shown under the setting name |
| `scope` | Preserved for metadata; current UI writes global settings |

The UI shows the full setting key, a readable label, description, default, modified indicator,
per-setting Reset, extension Reset all, and an Off badge for disabled extensions. Changes are
saved with the Settings modal Save button and synced to `settings.json` through the generic
configuration layer.

## Extension code rules

- Read only declared keys through `vscode.workspace.getConfiguration('<section>').get(key, fallback)`.
- Always provide the same fallback as the manifest default so the extension works without the
  configuration store being pre-populated.
- React to changes with `vscode.workspace.onDidChangeConfiguration` and check
  `event.affectsConfiguration('<section>')`. Apply changes live when possible; otherwise tell the
  user a restart/reload is required in the description.
- Use one namespace per extension and never depend on another vendor's legacy namespace. For
  example use `mrcode.python.*`, not `python.*`.
- Do not add extension-specific branches in core UI. The Settings UI is schema-driven; add fields
  to `contributes.configuration` instead.
- Descriptions explain what on/off or each option does, plus any restart requirement.

## Definition of done

- Every key read by `getConfiguration` exists in `contributes.configuration` with `type`,
  `default`, and a non-empty `description` (`enumDescriptions` for enums).
- Packaged VSIX contains the updated `package.json`; reinstall the VSIX or copy the updated
  manifest into `~/.mrcode/extensions/<publisher>.<name>/` before verifying the running app.
- The extension appears in Settings with its own tab and editable controls; changing a setting and
  clicking Save updates `~/.mrcode/storage/settings.json` and triggers the extension's change handler.
- Run `npx vitest run src/lib/extension-settings.test.ts src/lib/extension-manifests.test.ts`,
  extension typecheck/build, `npx tsc --noEmit`, and `cd src-tauri && cargo check`.

## Related implementation files

- `src/lib/extension-settings.ts` — schema parsing, controls, labels, query matching.
- `src/components/ExtensionSettingsPanel.tsx` — per-extension settings form.
- `src/components/SettingsModal.tsx` — extension tabs in the sidebar.
- `src-tauri/src/session/contributions.rs` — manifest configuration schema serialization.
- `src-tauri/src/session/configuration.rs` — defaults and persisted settings merge.
