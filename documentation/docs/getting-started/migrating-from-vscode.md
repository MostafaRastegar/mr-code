# Migrating from VS Code

This guide walks you through migrating from Visual Studio Code to MRCode. MRCode is designed to feel familiar -- your keybindings, themes, snippets, and most extensions carry over directly.

---

## Step 1: Install MRCode

Download and install MRCode for your platform from the [installation guide](installation.md), or build from source:

=== "macOS"

    Download the `.dmg` from GitHub Releases and drag MRCode to Applications.

=== "Linux"

    Install via `.deb`, `.rpm`, or `.AppImage` from GitHub Releases.

=== "Windows"

    Run the `.msi` or `.exe` installer from GitHub Releases.

---

## Step 2: Import Settings

MRCode uses the same `settings.json` format as VS Code. Copy your configuration files:

=== "macOS"

    ```bash
    # VS Code settings location
    # ~/Library/Application Support/Code/User/

    # Copy to MRCode
    cp ~/Library/Application\ Support/Code/User/settings.json \
       ~/Library/Application\ Support/mrcode/settings.json

    cp ~/Library/Application\ Support/Code/User/keybindings.json \
       ~/Library/Application\ Support/mrcode/keybindings.json

    cp -r ~/Library/Application\ Support/Code/User/snippets/ \
       ~/Library/Application\ Support/mrcode/snippets/
    ```

=== "Linux"

    ```bash
    # VS Code settings location
    # ~/.config/Code/User/

    # Copy to MRCode
    cp ~/.config/Code/User/settings.json ~/.config/mrcode/settings.json
    cp ~/.config/Code/User/keybindings.json ~/.config/mrcode/keybindings.json
    cp -r ~/.config/Code/User/snippets/ ~/.config/mrcode/snippets/
    ```

=== "Windows"

    ```powershell
    # VS Code settings location
    # %APPDATA%\Code\User\

    # Copy to MRCode
    Copy-Item "$env:APPDATA\Code\User\settings.json" "$env:APPDATA\mrcode\settings.json"
    Copy-Item "$env:APPDATA\Code\User\keybindings.json" "$env:APPDATA\mrcode\keybindings.json"
    Copy-Item -Recurse "$env:APPDATA\Code\User\snippets" "$env:APPDATA\mrcode\snippets"
    ```

!!! note "Unrecognized settings"
    Not all VS Code settings keys are recognized by MRCode yet. Unrecognized settings are silently ignored and will not cause errors. Core `editor.*`, `workbench.*`, `terminal.*`, and `files.*` settings have high compatibility.

---

## Step 3: Install Extensions

<!-- SCREENSHOT: screenshots/getting-started/migrating-import-vscode.png -->
!!! screenshot "Extensions view → Installed tab → Import from VS Code panel"
    Capture the import panel listing VS Code extensions with checkboxes.

MRCode searches and installs through the Visual Studio Marketplace gallery API and can also install local `.vsix` packages. Some extensions restrict third-party clients or depend on APIs not yet implemented in MRCode.

### Check Extension Availability

List your VS Code extensions and check availability:

```bash
# Export your VS Code extension list
code --list-extensions > my-extensions.txt

# Review the list and search for each in the Extensions view
cat my-extensions.txt
```

### Install Extensions

Install extensions one by one or use the CLI:

```bash
# Install from the marketplace
mrcode --install-extension rust-lang.rust-analyzer
mrcode --install-extension esbenp.prettier-vscode
mrcode --install-extension dbaeumer.vscode-eslint
```

### Common Extension Mapping

| VS Code Extension | Install Availability | Notes |
|---|---|---|
| Python (ms-python) | Available | Full functionality |
| Rust Analyzer | Available | Full functionality |
| Prettier | Available | Full functionality |
| ESLint | Available | Full functionality |
| GitLens | Available | Core features work |
| C/C++ (ms-vscode) | **Not available** | Use `clangd` instead |
| Live Share | **Not available** | VS Code-exclusive |
| GitHub Copilot | **Not compatible** | VS Code-specific API |
| Remote development | **Available via browser + `mrcode-server`** | Remote terminal, Git, Agent, files, and search; use SSH tunnel/TLS proxy for remote hosts |
| Jupyter | Available | Extension host API works; frontend rendering incomplete |

---

## Step 4: Verify Your Workspace

Open your project in MRCode and verify key workflows:

### Tasks

If you have a `.vscode/tasks.json`, test that your tasks run correctly:

1. Press ++ctrl+shift+p++ and type `Tasks: Run Task`.
2. Select a task and verify it executes as expected.

### Debug Configurations

Test your `.vscode/launch.json` debug configurations:

1. Open the Debug view (++ctrl+shift+d++).
2. Select a configuration from the dropdown.
3. Press ++f5++ to start debugging.

!!! warning
    Debug stepping (step over, step into, step out) is currently stubbed in MRCode. Breakpoints, continue, pause, and stop work correctly.

### Keybindings

Test your custom keyboard shortcuts:

1. Press ++ctrl+shift+p++ and type `Keyboard Shortcuts`.
2. Verify your custom bindings appear and work as expected.

---

## Key Architectural Differences

Understanding the differences helps set expectations:

| Area | VS Code | MRCode |
|------|---------|--------|
| **Runtime** | Electron (bundled Chromium + Node.js) | Tauri v2 (native webview + Rust) |
| **Memory usage** | 300-500 MB | ~50 MB |
| **Cold start** | 1-3 seconds | <100 ms |
| **Install size** | ~350 MB | <30 MB |
| **Extension marketplace** | Microsoft Marketplace | Marketplace gallery API + local `.vsix` |
| **Extension API coverage** | 100% | ~75% (targeting 95%+ for v1.0) |
| **Git backend** | Shells out to `git` CLI | Native `git2` Rust crate (no external binary) |
| **Terminal** | Built-in Node.js PTY | `portable-pty` (Rust) + xterm.js |
| **Remote development** | Full (SSH, WSL, Containers, Tunnels) | Not yet available (planned) |
| **Notebook support** | Full (Jupyter) | Extension host API only; frontend incomplete |
| **Language servers** | Bundled via extensions | 4 built-in (Python, Rust, Go, JSON) + extensions |

---

## Common Issues and Workarounds

??? failure "Extension fails to activate"
    - Check the Extension Host log in the Output panel for API compatibility errors.
    - The extension may depend on VS Code APIs not yet implemented in MRCode. See the [Compatibility Matrix](../reference/vscode-compatibility-matrix.md).
    - Try an older version of the extension that may use fewer APIs.

??? failure "Settings key not recognized"
    - MRCode silently ignores unrecognized settings. If a feature is not working as expected, check whether the corresponding setting is supported.
    - Core editor, terminal, and file settings have high compatibility. Some workbench layout and advanced settings may differ.

??? failure "Theme looks different"
    - MRCode supports VS Code TextMate color themes. If colors appear slightly different, it may be due to differences in the webview rendering engine (WebKit/WebView2 vs. Chromium).
    - Workbench colors are fully supported. Token colors use the same TextMate grammar system.

??? failure "Git pull fails with 'Merge required'"
    - MRCode's built-in `git pull` only supports fast-forward merges. If your branch has diverged, use the integrated terminal to run `git pull --rebase` or `git merge` manually.

??? failure "Extension requires Electron APIs"
    - Extensions using `require('electron')` will not work. MRCode provides equivalent functionality through the `vscode.env` namespace.
    - Check whether the extension provides a VSIX that works outside Electron or depends on unimplemented VS Code APIs.

---

## Getting Help

If you encounter issues during migration:

- **Search the docs** -- Use the search bar at the top of this site.
- **Check the FAQ** -- Common questions are answered in the [FAQ](../faq.md).
- **Report issues** -- File a bug report at [GitHub Issues](https://github.com/dmware-net/mrcode/issues) with the `vscode-compat` label.
- **Community** -- Ask questions in [GitHub Discussions](https://github.com/dmware-net/mrcode/discussions).

---

## See Also

- [VS Code Compatibility Matrix](../reference/vscode-compatibility-matrix.md) -- detailed API coverage
- [Installing Extensions](../extensions/installing-extensions.md) -- extension management guide
- [Quick Start](quick-start.md) -- get productive with MRCode in five minutes
