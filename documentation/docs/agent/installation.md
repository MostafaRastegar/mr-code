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
    extensions/mrc-agent/mrc-agent-1.1.0.vsix
    ```

    1. Open the Extensions view (++ctrl+shift+x++).
    2. Switch to the **Installed** tab and click **Install from VSIX…**.
    3. Select `mrc-agent-1.1.0.vsix` and reload the window when prompted.

=== "Build and package"

    ```bash
    cd extensions/mrc-agent
    npm install
    npm run typecheck
    npm test
    npm run build
    npm run package
    # installs mrc-agent-1.1.0.vsix
    ```

=== "From the marketplace"

    Search for **MRCode Agent** (`mrcode.mrc-agent`) in the Extensions view → Marketplace tab and click **Install**.

    In VS Code, install the same VSIX or the published extension from the Extensions view.

---

## 2. Install OpenCode

The extension needs the OpenCode CLI/server on the same machine:

```bash
opencode --version
# must report 2.6.0 or newer
```

Install OpenCode using its own installer or package manager for your platform (for example `npm`, `bun`, `brew`, or the official install script). Make sure the `opencode` executable is available on `PATH`.

### Binary discovery locations

If `mrc-agent.binaryPath` is empty, the extension searches for `opencode` in:

- `PATH`
- `~/.opencode/bin`
- `~/.local/bin`
- `/usr/local/bin`
- `/usr/bin`
- Version-manager locations: nvm, volta, asdf, bun, pnpm, fnm

You can also:

- Set `OPENCODE_BINARY` in the environment to an explicit path, or
- Set `mrc-agent.binaryPath` in settings to an explicit path.

---

## 3. Configure a provider

The agent uses the providers and models configured in OpenCode. If no provider is configured, the sidebar shows setup guidance:

<!-- SCREENSHOT: screenshots/agent/setup-not-connected.png -->
!!! screenshot "Activity Bar → MRCode Agent → setup panel when OpenCode is not ready"
    Capture the **Connect MRC Agent** panel showing the detection result, the install hint, and the **Provider & model setup** guidance.

Configure a provider/model using OpenCode's own setup (for example `opencode auth login` or an OpenCode config file), then retry from the sidebar or reload the window.

---

## 4. Connect

1. Click the **MRCode Agent** icon in the Activity Bar (or run **MRCode Agent: Open Agent** from the Command Palette).
2. The extension starts or attaches to the shared OpenCode server.
3. When the header status reads ready, the composer is enabled and you can start a session.

By default `mrc-agent.prewarm` is `true`, so the server starts automatically when a workspace is open.

<!-- SCREENSHOT: screenshots/agent/connected-ready.png -->
!!! screenshot "Activity Bar → MRCode Agent → ready state"
    Capture the sidebar after connection: the session bar is visible, the composer is enabled, and the status shows the OpenCode version.

---

## Verify the installation

Open the Command Palette and check that the **MRCode Agent** commands are listed:

- `MRCode Agent: Open Agent`
- `MRCode Agent: Open Agent Center`
- `MRCode Agent: New Session`
- `MRCode Agent: Start Server` / `MRCode Agent: Stop Server`
- `MRCode Agent: Generate Commit Messages`
- `MRCode Agent: Add Selection to Chat` / `Add File to Chat`
- `MRCode Agent: Fix with Agent` / `Explain` / `Review Code` / `Refactor` / `Debug` / `Deep Plan`

If the commands are missing, check that the extension is **Active** in the Extensions view and that MRCode/VS Code meets the minimum version (1.90+).

---

## Next steps

- [Quick start](quick-start.md)
- [Settings](settings.md)
- [Troubleshooting](troubleshooting.md)
