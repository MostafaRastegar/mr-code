---
title: Permissions and Auto Approve
description: How MRCode Agent reviews permissions, workspace rules, and Auto Approve settings — YOLO mode, read/edit/execute scope, browser, MCP, and notifications.
---

# Permissions and Auto Approve

The agent asks for permission before actions that read files, edit files, or execute commands unless your **Auto Approve** settings cover them. MRCode Agent shows each request as a card in the conversation and lets you respond once or save a workspace rule.

---

## Permission cards

When a permission request needs review, a card appears in the Chat tab with:

- The action/command the agent wants to run
- Affected files (with a **Details** expander where available)
- Actions to allow or deny
- **Always allow this action for this workspace** — saves a workspace permission rule
- A dismiss action for the request

![Agent sidebar → Chat tab → permission card](../assets/screenshots/agent/permission-card.png)

Responses are streamed back to OpenCode and the card shows the resolved decision.

---

## Workspace permissions

Open the **Workspace permissions** menu from the permissions shield icon in the agent header (when available). It shows:

- **Workspace permissions** — rules applied to this workspace
- **Saved workspace permissions** — rules already saved; refresh the list or delete individual rules
- A form to add a new permission rule (pattern placeholder `*`)

Saved rules are sent to the OpenCode session alongside the auto-approval policy so the session and the local rules stay in sync.

![Agent sidebar header → Workspace permissions menu](../assets/screenshots/agent/workspace-permissions-menu.png)

---

## Auto Approve settings

Open **Auto Approve settings** from the agent header **⋯** menu (it opens **Agent Center → Permissions**), or from settings with the `mrc-agent.autoApprove.*` keys.

| Setting | Scope | Default | Effect |
|---|---|---|---|
| `mrc-agent.autoApprove.yolo` | Global | `false` | **YOLO Mode** — auto-approves every OpenCode permission request. OpenCode hard-deny policies are still enforced |
| `mrc-agent.autoApprove.readProject` | Workspace | `true` | Auto-approve reading, listing, and searching inside the workspace |
| `mrc-agent.autoApprove.readAll` | Workspace | `false` | Extend read auto-approval outside the workspace (requires **Read project files**) |
| `mrc-agent.autoApprove.editProject` | Workspace | `true` | Auto-approve creating and editing files inside the workspace |
| `mrc-agent.autoApprove.editAll` | Workspace | `false` | Extend edit auto-approval outside the workspace (requires **Edit project files**) |
| `mrc-agent.autoApprove.executeSafe` | Workspace | `true` | Auto-approve terminal commands classified as safe |
| `mrc-agent.autoApprove.executeAll` | Workspace | `false` | Extend command auto-approval to commands that require approval (requires **Execute safe commands**) |
| `mrc-agent.autoApprove.gitCommit` | Workspace (global default) | `false` | Auto-approve `git commit` commands. Set globally in **Agent Center → Permissions** and override per workspace from the composer permissions menu |
| `mrc-agent.autoApprove.gitPush` | Workspace (global default) | `false` | Auto-approve plain `git push` commands. Force pushes (`--force`, `-f`, `--force-with-lease`, `--mirror`, `--delete`, `+refspec`) still require approval unless **Execute all commands** or YOLO Mode is on |
| `mrc-agent.autoApprove.browser` | Global | `false` | Auto-approve browser web fetch and web search tools |
| `mrc-agent.autoApprove.mcp` | Global | `false` | Auto-approve MCP server tools and resources |
| `mrc-agent.autoApprove.notifications` | Global | `false` | Show host and OS notifications for required approvals and commands running longer than 30 seconds |
| `mrc-agent.readPermissionPolicy` | — | `ask` | Legacy file-read policy. `allow` behaves like **Auto Approve → Read project files** |

!!! warning "YOLO Mode is global"
    Enabling `mrc-agent.autoApprove.yolo` affects every workspace in the window and auto-approves all permission requests except OpenCode hard denies. The header shows a **YOLO** badge while it is active; click it to manage Auto Approve settings.

When YOLO Mode is active, the badge in the agent header warns you, for example: *YOLO Mode is enabled. Click to manage Auto Approve settings.*

![Agent Center → Permissions tab (opened from Agent header → ⋯ → Auto Approve settings)](../assets/screenshots/agent/auto-approve-permissions-tab.png)

---

## How decisions are evaluated

For each permission request the extension:

1. Normalizes the OpenCode permission and the active rule set (global and workspace).
2. Checks OpenCode's hard-deny policies first — these can never be bypassed by Auto Approve or YOLO mode.
3. Evaluates Auto Approve scopes from most specific (workspace read/edit/execute/git commit/git push) to broader (read all, edit all, execute all) and global switches (browser, MCP).
4. Applies saved workspace permission rules.
5. If no rule matches, shows the permission card for a manual decision.

Dependent scopes require their parent: **Read all** requires **Read project files**, **Edit all** requires **Edit project files**, and **Execute all** requires **Execute safe commands**.

---

## Notifications

Enable `mrc-agent.autoApprove.notifications` (or **Enable notifications** in **Agent Center → Permissions**) to get host/OS notifications when:

- A permission request is waiting for approval, or
- An auto-approved command runs longer than 30 seconds

Notifications are off by default.

---

## Next steps

- [Agent Center](agent-center.md)
- [Settings](settings.md)
- [Agent sidebar](chat-sidebar.md)
