---
title: Marketplace
description: Browse, install, and update extensions from the dynamic MRCode Marketplace backed by this repository's GitHub extensions folder.
---

# Marketplace

MRCode includes a built-in **Marketplace** for its own extensions. The product list is read live from the repository's `extensions/` folder on GitHub:

`https://github.com/MostafaRastegar/mr-code/tree/main/extensions`

!!! note "Where extensions come from"
    The Marketplace lists every folder under `extensions/` that contains a `package.json` and at least one `.vsix` file. Other extensions can be installed from a VSIX file or imported from a local VS Code installation — see [Installing Extensions](installing-extensions.md).

<!-- SCREENSHOT: screenshots/extensions/extensions-marketplace.png -->
!!! screenshot "Extensions view → Marketplace tab → MRCode Marketplace source"
    Capture the Marketplace tab with the search box, **Refresh** button, category chips, and several extension cards with **Install** buttons.

---

## Dynamic product list

The list is built from the actual contents of the `extensions/` folder every time the Marketplace opens and whenever you click **Refresh**:

- Every folder under `extensions/` that contains a `package.json` **and at least one `.vsix` file** appears as a product card.
- The latest `*.vsix` file (highest semantic version in its filename, for example `git-history-1.1.0.vsix`) is treated as the current release and used for **Install**.
- Adding a new extension folder or placing a new `.vsix` file into an existing folder makes it appear in the list on the next refresh — no app update or hardcoded list is required.
- Removing the `.vsix` file removes the product from the list on the next refresh.
- Each card shows the icon, display name, `publisher.name`, version, description, and category tags.
- **View on GitHub** opens the source `extensions/` folder in your default browser; each card has an external-link icon to its own folder.

The catalog is cached locally as a fallback, so the previously loaded list is still visible with a warning when the network is unavailable.

---

## Updates

When an extension is installed, its installed version is compared with the latest `.vsix` version on GitHub:

- Extensions with newer versions show an **Update** badge.
- The **Extensions** icon in the Activity Bar shows a badge with the number of available updates, so you notice new updates without opening the Extensions view.
- The Marketplace header shows the number of available updates and a **Show updates** filter.
- The **Installed** tab shows an **Update** badge and an **Update to vX** button for each outdated extension.
- Clicking **Install** or **Update** downloads that `.vsix` from the repository and installs it through the standard VS Code-compatible extension installer, then reloads the installed list and the catalog.

<!-- SCREENSHOT: screenshots/extensions/activitybar-update-badge.png -->
!!! screenshot "Activity Bar → Extensions icon → update count badge"
    Capture the Activity Bar with a numeric badge (for example `2`) on the **Extensions** icon, and the Extensions view Marketplace tab open showing the **Update** badges next to it.

<!-- SCREENSHOT: screenshots/extensions/mrcode-marketplace-updates.png -->
!!! screenshot "Extensions view → Marketplace tab with update available and the Installed tab Update button"
    Capture a repository extension with the **Update** badge and **Update to vX** button in the Marketplace, plus an outdated installed extension with the same update button in the Installed tab.

---

## Search and filters

- **Search** filters by display name, extension name, publisher, description, categories, and keywords.
- **Category chips** filter by the categories declared in each extension's `package.json`.
- The **updates available** banner can toggle the **Show updates** filter.

---

## Refresh and cache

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

## Troubleshooting

| Symptom | Check |
|---|---|
| Marketplace is empty | The folder needs both `package.json` and a `.vsix` file; click **Refresh** after adding one |
| New `.vsix` is not listed yet | Click **Refresh**; make sure the filename ends with `-<semver>.vsix` (for example `git-history-1.1.0.vsix`) and is committed to the configured branch |
| Marketplace shows a warning | The list came from the local cache because GitHub could not be reached; check network access and try **Refresh** |
| GitHub API rate limit reached | Set `GITHUB_TOKEN` or rely on the automatic fallback to GitHub directory pages |
| Install fails | The VSIX download has a 200 MB limit; verify the extension supports MRCode/VS Code engines and try again |
| Extension installs but does not activate | See [Managing Extensions](managing-extensions.md#troubleshooting-extensions) and the [VS Code Compatibility Matrix](../reference/vscode-compatibility-matrix.md) |

---

## Next steps

- [Installing Extensions](installing-extensions.md)
- [Managing Extensions](managing-extensions.md)
- [Recommended Extensions](recommended-extensions.md)
- [Network and Data](../reference/network-and-data.md)
