---
title: Agent Troubleshooting
description: Fix common MRCode Agent problems — OpenCode not found, version/protocol mismatch, server startup, provider setup, permissions, and commit generation.
---

# Agent Troubleshooting

This page covers problems specific to the **MRCode Agent** extension. For general editor issues see [Troubleshooting](../troubleshooting.md).

---

## OpenCode binary not found

**Symptom:** the sidebar shows **OpenCode binary was not found** or *Failed to run opencode*.

**Fix:**

1. Verify OpenCode is installed and on `PATH`:

    ```bash
    opencode --version
    ```

2. If it is installed somewhere else, set the full path in one of two ways:
    - Setting `mrc-agent.binaryPath` in MRCode/VS Code settings
    - Environment variable `OPENCODE_BINARY`
3. The extension also searches `~/.opencode/bin`, `~/.local/bin`, `/usr/local/bin`, `/usr/bin`, and common version-manager locations (nvm, volta, asdf, bun, pnpm, fnm).
4. Reload the window (agent header **⋯** → **Reload window**) and retry.

If `mrc-agent.binaryPath` is set to a path that does not exist, the extension reports **Configured OpenCode binary was not found at `<path>`** — fix or clear the setting.

---

## Unsupported version or protocol error

**Symptom:** a message such as *OpenCode X uses an unsupported protocol* or version validation fails.

**Fix:**

- MRCode Agent requires **OpenCode >= 2.6.0** and a matching protocol major version.
- Upgrade OpenCode (`opencode --version` should report the new version).
- If you have multiple OpenCode installations, make sure the selected binary (via `mrc-agent.binaryPath` or the first match in `PATH`) is the upgraded one.
- If the version command times out, check that `opencode` is not a shell script prompting for input.

---

## Server does not start

**Symptom:** the sidebar keeps showing **Starting OpenCode server…** or the setup panel.

**Checks:**

1. Run `opencode serve` manually in a terminal to see startup errors (missing config, provider setup, port conflict).
2. The extension uses the shared OpenCode service described by `~/.local/state/opencode/service.json`; if that file is stale or points at a dead service, removing/restarting the OpenCode service can help next time the agent starts.
3. Check the header **⋯** menu: **Retry server** restarts startup, **Stop server** stops the extension-managed connection. **OpenCode Center** shows the current status and version.
4. If no provider is configured, OpenCode may refuse requests. Set up a provider in OpenCode (for example `opencode auth login`) or in **Agent Center**.

<!-- SCREENSHOT: screenshots/agent/troubleshooting-setup.png -->
!!! screenshot "Agent sidebar → setup panel with an error or detection failure"
    Capture the setup panel showing the detection result and error banner, plus the header **⋯** menu with **Retry server**.

---

## Model or provider missing

**Symptom:** the composer's model picker is empty or the request fails with a provider error.

**Fix:**

1. Open **Agent Center → Models** to confirm models are listed.
2. Configure providers in OpenCode (API keys, local providers, or OAuth integrations via **Agent Center → Integrations**).
3. Use **Agent Center → Overview** to check the server status and version.
4. See **Agent Center → Config** to inspect the effective OpenCode JSONC configuration.

---

## Permissions are too noisy or too permissive

- Too many prompts: enable the appropriate **Auto Approve** scopes, or click **Always allow this action for this workspace** on a card. See [Permissions](permissions.md).
- Agent does more than expected: open **Agent Center → Permissions** and check **YOLO** (`mrc-agent.autoApprove.yolo`), `readAll`, `editAll`, and `executeAll`. The header shows a **YOLO** badge when global YOLO Mode is on.
- A permission keeps coming back: check whether OpenCode hard-deny policies are blocking it — hard denies are never auto-approved.

---

## Context commands do nothing

- **Fix/Explain/Review/Refactor/Debug/Deep Plan** need a file target. If you ran one on a folder you will see **MRCode Agent: choose a file, not a folder**. Open a file or select code in the editor first.
- **Add Selection to Chat** requires a non-empty selection; otherwise **MRCode Agent: select some text to add to chat**.
- **Add File to Chat** requires an open file; otherwise **MRCode Agent: open a file to add to chat**.
- The target `mrc-*` skill must be available to the OpenCode workspace. Check **Agent Center → Skills**; the prompt uses `/mrc-fix`, `/mrc-explain`, `/mrc-review`, `/mrc-refactor`, `/mrc-debug`, or `/mrc-deep-plan`.

---

## Commit message generation issues

- **No git changes found.** — stage or modify files first; the command only looks at the working tree.
- **Nothing happens / long wait** — large diffs take longer; run **MRCode Agent: Stop Commit Message Generation** to cancel all active generations.
- **Wrong split** — review the suggested file groups; commit files separately according to the plan.

---

## The extension does not activate

1. Open Extensions (++ctrl+shift+x++) → **Installed** and confirm **MRCode Agent** is **Active**.
2. Verify the host meets the minimum version: MRCode or VS Code 1.90+.
3. Reload the window.
4. Reinstall from `extensions/mrc-agent/mrc-agent-1.1.0.vsix` if the installed build is stale.

---

## Still stuck

- Open **Agent Center → Overview** and copy the status/version shown in the header.
- Capture the sidebar error banner and the setup panel for a bug report.
- Report issues at [github.com/dmware-net/mrcode/issues](https://github.com/dmware-net/mrcode/issues).
