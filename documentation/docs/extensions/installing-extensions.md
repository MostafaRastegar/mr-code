---
title: Installing Extensions
description: Install extensions in MRCode from the built-in Marketplace, a VSIX file, or from a local VS Code installation.
---

# Installing Extensions

Extensions add languages, debuggers, tools, and agent capabilities to MRCode. MRCode uses the same extension format as Visual Studio Code (`.vsix`) and runs extensions in a separate Node.js extension host.

!!! note "Where extensions come from"
    The Marketplace tab lists extensions from this repository's `extensions/` folder dynamically (any folder with a `package.json` and a `.vsix`). For other extensions, install a `.vsix` file or import one from a local VS Code installation. See [Marketplace](marketplace.md) for details.

---

## Open the Extensions view

- Click the **Extensions** icon in the Activity Bar, or
- Press ++ctrl+shift+x++ (++cmd+shift+x++ on macOS), or
- Open the Command Palette (++ctrl+shift+p++) and run `Extensions: Show Extensions`.

The Extensions panel opens with two tabs: **Marketplace** and **Installed (N)**. The Marketplace tab lists the repository's extensions from `MostafaRastegar/mr-code/extensions`.

<!-- SCREENSHOT: screenshots/extensions/extensions-marketplace.png -->
!!! screenshot "Extensions view → Marketplace tab → MRCode Marketplace"
    Capture the Extensions view with the Marketplace tab active, showing several repository extension cards with icons, descriptions, versions, category tags, and **Install** buttons.

---

## Install from the Marketplace

1. Open the Extensions view and select the **Marketplace** tab.
2. The list loads automatically from `MostafaRastegar/mr-code/extensions` and shows every folder that contains a `package.json` and a `.vsix` file.
3. Filter the list with **Search MRCode extensions…** or the category chips.
4. Click **Install** on a card. MRCode downloads that extension's `.vsix` from the repository and installs it. Cards that are already installed show **Installed**; cards with a newer version show **Update** and an **Update to vX** button.
5. To pick up a newly added `.vsix` file, click **Refresh**.

See [Marketplace](marketplace.md#dynamic-product-list) for how the dynamic list and updates work.

Extensions that need a language server or debug adapter are installed with their own dependencies; see [Recommended Extensions](recommended-extensions.md) for the extensions maintained in this repository.

<!-- SCREENSHOT: screenshots/extensions/installing-progress.png -->
!!! screenshot "Extensions view → install in progress"
    Capture the moment after clicking **Install** on a Marketplace card: the button showing **Installing…** and the info banner after completion (for example `Installed Git History v1.0.0`).

---

## Install from a VSIX file

Use this for locally built extensions, internal packages, and the repository's own extensions.

1. Open the Extensions view and switch to the **Installed** tab.
2. Click **Install from VSIX…** in the toolbar.
3. Pick a `.vsix` file in the file dialog.
4. MRCode extracts the package into the extensions directory and activates it according to its activation events.

!!! tip "Installing MRCode Agent"
    The MRCode Agent extension ships in this repository as `extensions/mrc-agent/mrc-agent-1.1.0.vsix`. See the dedicated guide: [Installing MRCode Agent](../agent/installation.md).

---

## Import extensions from VS Code

MRCode can detect extensions installed in a local Visual Studio Code installation and import them.

1. Switch to the **Installed** tab in the Extensions view.
2. Click **Import from VS Code**.
3. A panel lists the VS Code extensions found on this machine. Use the filter box to search, select the extensions you want, and confirm the import.
4. MRCode installs matching VSIX packages into its own extensions directory. Extensions with no compatible build are skipped and reported in the panel.

<!-- SCREENSHOT: screenshots/extensions/import-from-vscode.png -->
!!! screenshot "Extensions view → Installed tab → Import from VS Code panel"
    Capture the import panel listing detected VS Code extensions with checkboxes, the filter search box, and the Import/Clear selection buttons.

---

## Requirements and permissions

- Extensions run in a separate **Node.js extension host** process, not inside the UI process.
- Filesystem and network access by extensions follows MRCode's sandbox and permission model; see [Extension System](../architecture/extension-system.md) and [Security](../architecture/security.md).
- Extension secrets are stored through the OS keyring (`SecretStorage`).
- Some VS Code extensions rely on APIs that are not yet implemented. Check the [VS Code Compatibility Matrix](../reference/vscode-compatibility-matrix.md) before installing large extension suites.

---

## Next steps

- [Managing Extensions](managing-extensions.md) — enable, disable, configure, and remove extensions.
- [Marketplace](marketplace.md) — marketplace sources and search behavior.
- [Recommended Extensions](recommended-extensions.md) — extensions maintained in this repository.
