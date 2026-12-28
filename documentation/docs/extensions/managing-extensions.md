---
title: Managing Extensions
description: Enable, disable, configure, and remove extensions in MRCode, and inspect extension contributions.
---

# Managing Extensions

Open the Extensions view (++ctrl+shift+x++) and switch to the **Installed** tab to see every extension known to MRCode.

<!-- SCREENSHOT: screenshots/extensions/extensions-installed.png -->
!!! screenshot "Extensions view → Installed tab"
    Capture the Installed tab with several extensions listed, showing each extension's icon, name, `publisher.name` ID, version, and the **Active** / **Inactive** status label.

---

## Enable and disable extensions

Each installed extension row has an action button on the right:

- **Disable** — stops the extension and prevents it from activating until re-enabled. Its contributions (commands, languages, views) are removed and it shows as **Inactive**.
- **Enable** — activates an inactive extension again and registers its contributions.
- The **gear** button opens the extension's settings section.

!!! tip
    Disabling an extension is faster than uninstalling when you are troubleshooting a conflict. Reload the window after toggling extensions that register language servers or debug adapters.

---

## Extension settings

Extensions declare settings under `contributes.configuration`. To configure one:

1. Open the **Extensions** view and find the extension in the Installed tab.
2. Click the gear icon to jump directly to its settings, or
3. Open **Settings** (++ctrl+,++) and search for the extension name or setting key.

Settings are stored in MRCode's JSON settings file and are scoped by extension where applicable. For the MRCode Agent extension, see [Agent Settings](../agent/settings.md).

---

## Explore what an extension contributes

Extensions can add:

| Contribution | Where it appears |
|---|---|
| **Commands** | Command Palette (++ctrl+shift+p++) and keybindings |
| **Languages & grammars** | Syntax highlighting, language IDs, snippets |
| **Language servers** | IntelliSense, diagnostics, formatting, go-to-definition |
| **Debuggers** | Run and Debug view, `launch.json` configurations |
| **Views & tree views** | Activity Bar icons and sidebar views |
| **Webviews** | Custom panels such as the Agent sidebar and Agent Center |
| **Themes** | Color themes, file icon themes, product icon themes |
| **Status bar items** | Status bar indicators and actions |
| **Keybindings & menus** | Editor context menu, Explorer context menu, command palette |
| **Settings** | Entries in the settings UI and JSON |

Extension contributions are loaded when the extension activates. Some contributions (commands, menus, keybindings) are registered statically from `package.json` so they are visible before activation.

---

## Remove an extension

1. Open the Extensions view → **Installed** tab.
2. Open the extension's actions and choose **Uninstall** (or remove it from MRCode's extensions directory in the desktop app).
3. Reload the window if a language server or status bar item remains active.

Uninstalling removes the extension package and its contributions. Extension settings may remain in your settings file; remove them manually if needed.

---

## Updating extensions

Installed extensions do not update automatically. Extensions from the repository's `extensions/` folder are checked against the MRCode Marketplace catalog (the latest `.vsix` version in each folder) when you open the Extensions view.

### Update from MRCode Marketplace

1. Open the Extensions view (++ctrl+shift+x++) and select the **Marketplace** tab.
2. If any installed extension has a newer `.vsix` in `MostafaRastegar/mr-code/extensions`, the Marketplace tab shows a badge with the number of updates and an **updates available** banner. Use **Show updates** to filter the list.
3. Click **Update to vX** on the card, or open the **Installed** tab and click the **Update to vX** button on the outdated extension.
4. MRCode downloads the new `.vsix`, installs it over the old version, and refreshes the Installed list and the catalog.

<!-- SCREENSHOT: screenshots/extensions/managing-update-button.png -->
!!! screenshot "Extensions view → Installed tab with an outdated extension"
    Capture an installed extension showing the **Update** badge, the latest version next to the installed version, and the **Update to vX** button.

### Update from VS Code Marketplace

1. Switch to the **VS Code Marketplace** source and search for the extension.
2. If the marketplace version is newer than the installed version, MRCode shows **Install** instead of **Installed**.
3. Click **Install** to replace the installed version, then reload the window.

---

## Troubleshooting extensions

- **Extension does not activate** — check its `activationEvents` and whether it appears as **Active** in the Installed tab. Open the extension host logs from the Output panel.
- **Command missing from the palette** — the extension may be disabled, failed to activate, or its `contributes.commands` were not loaded.
- **Language features not working** — confirm the language server starts; see [Troubleshooting](../troubleshooting.md).
- **Extension host crash** — the extension host manager restarts the process; an extension that crashes repeatedly may need to be disabled.

---

## Next steps

- [Installing Extensions](installing-extensions.md)
- [Marketplace](marketplace.md)
- [Extension Development](../extension-development/getting-started.md)
