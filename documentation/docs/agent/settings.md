---
title: Agent Settings
description: Complete reference for mrc-agent.* settings and the MRCode Agent command palette commands.
---

# Agent Settings

MRCode Agent contributes settings under the `mrc-agent.*` namespace and the **MRCode Agent** command category. Open **Settings** (++ctrl+,++) and search for `mrc-agent` to edit them.

---

## Settings reference

| Setting | Type | Default | Scope | Description |
|---|---|---|---|---|
| `mrc-agent.binaryPath` | string | `""` | User/Workspace | Explicit path to the `opencode` binary. Leave empty to auto-detect (requires OpenCode >= 2.6.0) |
| `mrc-agent.readPermissionPolicy` | `ask` \| `allow` | `ask` | User/Workspace | Legacy file-read policy. When `allow`, behaves like **Auto Approve → Read project files** |
| `mrc-agent.prewarm` | boolean | `true` | User/Workspace | Start OpenCode automatically for the open workspace |
| `mrc-agent.autoApprove.yolo` | boolean | `false` | Global | YOLO Mode — auto-approve every OpenCode permission request (OpenCode hard-deny policies still enforced) |
| `mrc-agent.autoApprove.readProject` | boolean | `true` | Workspace | Auto-approve reading, listing files, and searching inside the workspace |
| `mrc-agent.autoApprove.readAll` | boolean | `false` | Workspace | Extend read auto-approval outside the workspace (requires **Read project files**) |
| `mrc-agent.autoApprove.editProject` | boolean | `true` | Workspace | Auto-approve creating and editing files inside the workspace |
| `mrc-agent.autoApprove.editAll` | boolean | `false` | Workspace | Extend edit auto-approval outside the workspace (requires **Edit project files**) |
| `mrc-agent.autoApprove.executeSafe` | boolean | `true` | Workspace | Auto-approve terminal commands classified as safe |
| `mrc-agent.autoApprove.executeAll` | boolean | `false` | Workspace | Extend command auto-approval to commands requiring approval (requires **Execute safe commands**) |
| `mrc-agent.autoApprove.gitCommit` | boolean | `false` | Workspace / Global default | Auto-approve `git commit` commands |
| `mrc-agent.autoApprove.gitPush` | boolean | `false` | Workspace / Global default | Auto-approve plain `git push` commands; force pushes and remote deletes still require approval |
| `mrc-agent.autoApprove.browser` | boolean | `false` | Global | Auto-approve browser web fetch and web search tools |
| `mrc-agent.autoApprove.mcp` | boolean | `false` | Global | Auto-approve MCP server tools and resources |
| `mrc-agent.autoApprove.notifications` | boolean | `false` | Global | Show host and OS notifications for required approvals and commands running longer than 30 seconds |
| `mrc-agent.isolateAgentProfiles` | boolean | `false` | User/Workspace | Keep model and reasoning effort separate per agent; managed from **Agent Center → Agent Profiles** |
| `mrc-agent.agentProfiles` | string | `""` | User/Workspace | Serialized per-agent model and effort profiles; managed from **Agent Center → Agent Profiles** |

!!! tip
    Auto Approve settings also have a UI with explanations in **Agent Center → Permissions** (open it from the agent header **⋯** → **Auto Approve settings**). See [Permissions and Auto Approve](permissions.md).

---

## Commands

All commands appear in the Command Palette under the **MRCode Agent** category:

| Command | Title | Notes |
|---|---|---|
| `mrc-agent.openView` | Open Agent | Focus the Agent sidebar |
| `mrc-agent.openCenter` | Open Agent Center | Open the Agent Center panel |
| `mrc-agent.newSession` | New Session | Start a new agent session |
| `mrc-agent.abortRun` | Stop Current Run | Abort the active run |
| `mrc-agent.startServer` | Start Server | Start the OpenCode server |
| `mrc-agent.stopServer` | Stop Server | Stop the extension-managed server |
| `mrc-agent.refresh` | Refresh Sessions | Reload the session list |
| `mrc-agent.reloadWindow` | Reload Window | Reload the application window |
| `mrc-agent.generateCommitMessages` | Generate Commit Messages | See [Git Commit Messages](git-commit-messages.md) |
| `mrc-agent.generateCommitMessage` | Generate Commit Message with MRCode Agent | VS Code Source Control title button; writes the generated message to the commit input |
| `mrc-agent.stopCommitGeneration` | Stop Commit Message Generation | Cancel active generations |
| `mrc-agent.addSelectionToChat` | Add Selection to Chat | ++ctrl+alt+a++ |
| `mrc-agent.addFileToChat` | Add File to Chat | ++ctrl+alt+f++ |
| `mrc-agent.addTerminalToChat` | Add Terminal Output to Chat | Reads the active MRCode terminal buffer into the composer |
| `mrc-agent.fixWithAgent` | Fix with Agent | See [Context commands](context-commands.md) |
| `mrc-agent.explainWithAgent` | Explain with Agent | See [Context commands](context-commands.md) |
| `mrc-agent.reviewWithAgent` | Review Code with Agent | See [Context commands](context-commands.md) |
| `mrc-agent.refactorWithAgent` | Refactor with Agent | See [Context commands](context-commands.md) |
| `mrc-agent.debugWithAgent` | Debug with Agent | See [Context commands](context-commands.md) |
| `mrc-agent.deepPlanWithAgent` | Deep Plan with Agent | See [Context commands](context-commands.md) |

---

## Activation events

The extension activates on startup (`onStartupFinished`), when the Agent view is opened (`onView:mrc-agent.view`), and for each contributed command.

---

## Next steps

- [Permissions and Auto Approve](permissions.md)
- [Agent Center](agent-center.md)
- [Troubleshooting](troubleshooting.md)
