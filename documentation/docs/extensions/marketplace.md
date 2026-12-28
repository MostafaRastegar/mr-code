---
title: Marketplace
description: How the MRCode extension marketplace works, which sources are queried, and how to switch to Open VSX.
---

# Marketplace

MRCode includes a built-in extension marketplace backed by the same gallery API that Visual Studio Code uses. Search results include the extension icon, description, version, rating, and install count.

---

## Marketplace sources

| Source | Endpoint | When used |
|---|---|---|
| **Visual Studio Marketplace** (default) | `https://marketplace.visualstudio.com/_apis/public/gallery` | Default for all builds |
| **Open VSX** | `https://open-vsx.org/api` | When `MRCODE_MARKETPLACE_SOURCE` is set to `openvsx` or `open-vsx` |

To switch the source before launching MRCode:

=== "Linux / macOS"

    ```bash
    MRCODE_MARKETPLACE_SOURCE=openvsx npm run tauri:dev
    # or for an installed app
    MRCODE_MARKETPLACE_SOURCE=openvsx mrcode
    ```

=== "Windows (PowerShell)"

    ```powershell
    $env:MRCODE_MARKETPLACE_SOURCE = "openvsx"
    npm run tauri:dev
    ```

The source is read at request time by the Rust `marketplace` module. Restart MRCode after changing the environment variable. See [Network and Data](../reference/network-and-data.md) for the complete list of endpoints MRCode contacts.

---

## Searching and installing

1. Open the Extensions view (++ctrl+shift+x++).
2. On the **Marketplace** tab, type a query and press ++enter++ or click **Search**.
3. Results appear as cards with **Install** buttons. Extensions already installed show **Installed**.
4. Click **Install** to download and install the VSIX. Installation is also available from a `.vsix` file under the **Installed** tab via **Install from VSIX…**.

!!! note "Marketplace is desktop-only"
    Marketplace search and installation use the native Rust backend (`marketplace_*` commands) and are available in the desktop application. Browser mode does not query the marketplace; in browser mode connect to a remote workspace or use the desktop app to install extensions.

---

## Ratings, installs, and versions

- **Rating** — average marketplace rating with the number of ratings in parentheses.
- **Installs** — total install count reported by the marketplace.
- **Version** — the latest version offered by the marketplace; installed extensions show their installed version in the Installed tab.

<!-- SCREENSHOT: screenshots/extensions/marketplace-results.png -->
!!! screenshot "Extensions view → Marketplace tab → search results"
    Capture a search (for example `python`) with several result cards visible, including the rating, install count, version, and **Install** buttons.

---

## Marketplace troubleshooting

| Symptom | Check |
|---|---|
| Search returns nothing | Network access to the marketplace endpoint; try a different query; check the error banner at the top of the panel |
| Install fails | The VSIX download has a 200 MB limit; verify the extension supports MRCode/VS Code engines and try again |
| Extension installs but does not activate | See [Managing Extensions](managing-extensions.md#troubleshooting-extensions) and the [VS Code Compatibility Matrix](../reference/vscode-compatibility-matrix.md) |
| Open VSX not used | Restart the app after setting `MRCODE_MARKETPLACE_SOURCE=openvsx` |

---

## Next steps

- [Installing Extensions](installing-extensions.md)
- [Managing Extensions](managing-extensions.md)
- [Recommended Extensions](recommended-extensions.md)
