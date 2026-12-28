---
title: Marketplace
description: Browse and install extensions from the dynamic MRCode Marketplace backed by the GitHub extensions folder and updates, or fall back to the VS Code Marketplace.
---

# Marketplace

The Extensions view has a built-in **Marketplace** tab with two sources:

| Source | Data source | Best for |
|---|---|---|
| **MRCode Marketplace** (default) | The `extensions/` folder of this repository (`MostafaRastegar/mr-code`) read dynamically from GitHub | The first-party MRCode extensions and their updates |
| **VS Code Marketplace** | Visual Studio Marketplace (or Open VSX) gallery API | Third-party VS Code extensions |

<!-- SCREENSHOT: screenshots/extensions/extensions-marketplace.png -->
!!! screenshot "Extensions view → Marketplace tab → MRCode Marketplace source"
    Capture the Marketplace tab with the **MRCode Marketplace** source selected, the source switcher, search box, **Refresh** button, category chips, and several extension cards with **Install** buttons.

---

## MRCode Marketplace

The **MRCode Marketplace** source is connected live to the repository's extensions folder:

`https://github.com/MostafaRastegar/mr-code/tree/main/extensions`

### Dynamic product list

The list is built from the actual contents of the `extensions/` folder every time the Marketplace opens (and whenever you click **Refresh**):

- Every folder under `extensions/` that contains a `package.json` **and at least one `.vsix` file** appears as a product card.
- The latest `*.vsix` file (highest semantic version in its filename) is treated as the current release and used for **Install**.
- Adding a new extension folder or dropping a new `.vsix` file into an existing folder makes it appear in the list on the next refresh — no app update or hardcoded list is required.
- Removing a `.vsix` file removes the product from the list on the next refresh.
- Each card shows the icon, display name, `publisher.name`, version, description, and category tags.
- The **View on GitHub** link opens the source `extensions/` folder; each card has an external-link icon to its own folder.

The catalog is read from GitHub and cached locally as a fallback, so the previously loaded list is still visible with a warning when the network is unavailable.

### Updates

When an extension is installed, its installed version is compared with the latest `.vsix` version on GitHub:

- Extensions with newer versions show an **Update** badge.
- The Marketplace header shows the number of available updates and a **Show updates** filter.
- The **Installed** tab shows an **Update** badge and an **Update to vX** button for each outdated extension.
- Clicking **Install** or **Update** downloads that `.vsix` from the repository and installs it through the standard VS Code-compatible extension installer, then reloads the installed list and the catalog.

<!-- SCREENSHOT: screenshots/extensions/mrcode-marketplace-updates.png -->
!!! screenshot "Extensions view → Marketplace tab with update available and the Installed tab Update button"
    Capture a repository extension with the **Update** badge and **Update to vX** button in the Marketplace source, plus an outdated installed extension with the same update button in the Installed tab.

### Search and filters

- **Search** filters by display name, extension name, publisher, description, categories, and keywords.
- **Category chips** filter by the categories declared in each extension's `package.json`.
- The **updates available** banner can toggle the **Show updates** filter.

### Refresh and cache

- Opening the Extensions view fetches a fresh catalog from GitHub automatically.
- **Refresh** forces another fetch and shows **Refreshing...** while it runs.
- If the GitHub API rate limit is reached, MRCode falls back to reading the GitHub directory pages directly; if all requests fail, the cached catalog is shown with a warning.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `MRCODE_MARKETPLACE_REPO` | `MostafaRastegar/mr-code` | GitHub `owner/repo` that contains the `extensions/` folder |
| `MRCODE_MARKETPLACE_REF` | `main` | Branch, tag, or commit to read |
| `GITHUB_TOKEN` | unset | Optional token sent to the GitHub API to raise the rate limit |

Set the variables before launching MRCode. See [Network and Data](../reference/network-and-data.md) for the endpoints contacted.

---

## VS Code Marketplace

The **VS Code Marketplace** source uses the VS Code gallery API (or Open VSX) so you can install third-party extensions.

### Marketplace sources

| Source | Endpoint | When used |
|---|---|---|
| **Visual Studio Marketplace** (default) | `https://marketplace.visualstudio.com/_apis/public/gallery` | Default for the VS Code Marketplace source |
| **Open VSX** | `https://open-vsx.org/api` | When `MRCODE_MARKETPLACE_SOURCE` is set to `openvsx` or `open-vsx` |

To switch the VS Code Marketplace source before launching MRCode:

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

### Searching and installing

1. Open the Extensions view (++ctrl+shift+x++).
2. On the **Marketplace** tab, select the **VS Code Marketplace** source.
3. Type a query and press ++enter++ or click **Search**.
4. Results appear as cards with ratings, install counts, and **Install** buttons. Extensions already installed show **Installed**.
5. Click **Install** to download and install the VSIX. Installation is also available from a `.vsix` file under the **Installed** tab via **Install from VSIX…**.

<!-- SCREENSHOT: screenshots/extensions/marketplace-results.png -->
!!! screenshot "Extensions view → Marketplace tab → VS Code Marketplace search results"
    Capture a search (for example `python`) with several result cards visible, including the rating, install count, version, and **Install** buttons.

!!! note "Marketplace is desktop-only"
    Marketplace sources and installation use the native Rust backend and are available in the desktop application. Browser mode does not query the marketplace; in browser mode connect to a remote workspace or use the desktop app to install extensions.

---

## Marketplace troubleshooting

| Symptom | Check |
|---|---|
| MRCode Marketplace is empty | The folder needs both `package.json` and a `.vsix` file; click **Refresh** after adding one |
| MRCode Marketplace shows a warning | The list came from the local cache because GitHub could not be reached; check network access and try **Refresh** |
| GitHub API rate limit reached | Set `GITHUB_TOKEN`, or rely on the automatic fallback to GitHub directory pages |
| New `.vsix` is not listed yet | Click **Refresh**; make sure the filename ends with `-<semver>.vsix` (for example `git-history-1.1.0.vsix`) and is committed to the configured branch |
| Search returns nothing in VS Code Marketplace | Network access to the marketplace endpoint; try a different query; check the error banner |
| Install fails | The VSIX download has a 200 MB limit; verify the extension supports MRCode/VS Code engines and try again |
| Extension installs but does not activate | See [Managing Extensions](managing-extensions.md#troubleshooting-extensions) and the [VS Code Compatibility Matrix](../reference/vscode-compatibility-matrix.md) |
| Open VSX not used | Restart the app after setting `MRCODE_MARKETPLACE_SOURCE=openvsx` |

---

## Next steps

- [Installing Extensions](installing-extensions.md)
- [Managing Extensions](managing-extensions.md)
- [Recommended Extensions](recommended-extensions.md)
- [Network and Data](../reference/network-and-data.md)
