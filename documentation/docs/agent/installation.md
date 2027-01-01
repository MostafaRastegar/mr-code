---
title: Installing MRCode Agent
description: Install the MRCode Agent extension from a VSIX or the marketplace, install OpenCode, and verify the connection.
---

# Installing MRCode Agent

MRCode Agent is an extension for MRCode and Visual Studio Code. It requires a local OpenCode installation (`opencode >= 2.6.0`).

---

## 1. Install the extension

=== "From the repository VSIX"

    The repository includes a packaged VSIX:

    ```bash
    extensions/mrc-agent/mrc-agent-1.2.6.vsix
    ```

    1. Open the Extensions view (++ctrl+shift+x++).
    2. Switch to the **Installed** tab and click **Install from VSIX…**.
    3. Select `mrc-agent-1.2.6.vsix` and reload the window when prompted.

=== "Build and package"

    ```bash
    cd extensions/mrc-agent
    npm install
    npm run typecheck
    npm test
    npm run build
    npm run package
    # installs mrc-agent-1.2.6.vsix
    ```

=== "From the marketplace"

    Search for **MRCode Agent** (`MostafaRastegar.mrc-agent`) in the Extensions view → Marketplace tab and click **Install**.

    Or open the [Marketplace page](https://marketplace.visualstudio.com/items?itemName=MostafaRastegar.mrc-agent) and click **Install**.

    In VS Code, install the same VSIX or the published extension from the Extensions view.

---

## 2. Install OpenCode

The extension needs the OpenCode CLI/server on the same machine:

```bash
opencode --version
# must report 2.6.0 or newer
```

The setup panel can detect OpenCode automatically and can start an installer for you in the integrated terminal. You can also install from [opencode.ai](https://opencode.ai/) or run one of these commands:

| Method | Command | Platforms |
|---|---|---|
| Install script | `curl -fsSL https://opencode.ai/v2/install \| bash` | Linux, macOS |
| npm | `npm install -g @opencode/cli` | Linux, macOS, Windows |
| Bun | `bun install -g --trust @opencode/cli` | Linux, macOS, Windows |
| Homebrew | `brew install anomalyco/tap/opencode-v2` | Linux, macOS |
| Arch (paru) | `paru -S opencode-beta` | Linux |

The OpenCode desktop app is also detected (for example `%LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode-desktop.exe` on Windows).

### Binary discovery locations

If `mrc-agent.binaryPath` is empty, the extension searches for `opencode` in this order:

1. The `OPENCODE_BINARY` environment variable.
2. `which -a opencode` on Linux/macOS, or `where opencode` on Windows (PATH results).
3. `PATH` directories.
4. Version-manager and package-manager locations: nvm, volta, asdf, bun, pnpm, fnm, npm global prefix, Scoop, Chocolatey, WinGet.
5. Platform locations: `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`, `/snap/bin`, `/home/linuxbrew/.linuxbrew/bin`, `~/.opencode/bin`, `~/.local/bin`, `~/bin`.
6. The Windows desktop app folder: `%LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode*.exe` and `%LOCALAPPDATA%\Programs\opencode\opencode*.exe`.

When a Windows npm shim (`opencode.cmd`) is found, the extension resolves the real binary next to it (`node_modules\@opencode\cli\bin\opencode.exe`) and prefers that; otherwise it runs the shim through `cmd /C`.

You can also:

- Set `OPENCODE_BINARY` in the environment to an explicit path, or
- Set `mrc-agent.binaryPath` in settings to an explicit path.

---

## 3. Configure a provider

The agent uses the providers and models configured in OpenCode. If no provider is configured, the sidebar shows setup guidance in three steps (binary, provider/model, start server):

![Activity Bar → MRCode Agent → setup panel when OpenCode is not ready](../assets/screenshots/agent/setup-not-connected.png)

Errors such as a missing OpenCode binary appear in a dismissible banner above the setup panel; they do not block the panel or the composer once the client is connected.

Configure a provider/model using OpenCode's own setup (for example `opencode auth login` or an OpenCode config file), then retry from the sidebar or reload the window.

---

## 4. Connect

1. Click the **MRCode Agent** icon in the Activity Bar (or run **MRCode Agent: Open Agent** from the Command Palette).
2. The extension starts or attaches to the shared OpenCode server.
3. When the header status reads ready, the composer is enabled and you can start a session.

By default `mrc-agent.prewarm` is `true`, so the server starts automatically when a workspace is open.

![Activity Bar → MRCode Agent → ready state](../assets/screenshots/agent/connected-ready.png)

---

## Verify the installation

Open the Command Palette and check that the **MRCode Agent** commands are listed:

- `MRCode Agent: Open Agent`
- `MRCode Agent: Open Agent Center`
- `MRCode Agent: New Session`
- `MRCode Agent: Start Server` / `MRCode Agent: Stop Server`
- `MRCode Agent: Generate Commit Messages`
- `MRCode Agent: Add Selection to Chat` / `Add File to Chat` / `Add Terminal Output to Chat`
- `MRCode Agent: Fix with Agent` / `Explain` / `Review Code` / `Refactor` / `Debug` / `Deep Plan`

If the commands are missing, check that the extension is **Active** in the Extensions view and that MRCode/VS Code meets the minimum version (1.90+).

---

## Next steps

- [Quick start](quick-start.md)
- [Settings](settings.md)
- [Troubleshooting](troubleshooting.md)
