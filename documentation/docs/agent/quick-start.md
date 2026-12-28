---
title: Agent Quick Start
description: Open the MRCode Agent sidebar, start a session, send a prompt, review permissions and changes, and commit with generated messages.
---

# Agent Quick Start

This walkthrough goes from a connected sidebar to a reviewed change committed with an agent-generated message.

---

## 1. Open the Agent sidebar

Click the **MRCode Agent** icon in the Activity Bar. If the extension is not visible, open the Command Palette and run **MRCode Agent: Open Agent**.

The sidebar header has four tabs: **Chat**, **Ask**, **Changes**, and **Context**.

![Agent sidebar → Chat tab → empty session](../assets/screenshots/agent/quick-start-empty.png)

---

## 2. Start a session and send a prompt

1. Click **New task** (plus icon) in the header or the **New session** button in the session bar.
2. Optionally pick the **agent** (for example Build or Plan), a **model**, and a **reasoning effort** from the composer controls.
3. Type your request in the composer and press ++enter++ to send.

While the agent works, the Chat tab streams text, tool calls, and any subagent activity. Queued follow-up messages show above the composer and can be cancelled before they run.

![Agent sidebar → Chat tab with a running session](../assets/screenshots/agent/quick-start-streaming.png)

---

## 3. Review permissions

When the agent asks to read a file, run a command, or edit outside your auto-approved scope, a permission card appears in the conversation. Review the target and choose to allow once, always allow for the workspace, or dismiss.

See [Permissions and Auto Approve](permissions.md) for the full model and how to reduce prompts safely.

<!-- SCREENSHOT: screenshots/agent/quick-start-permission.png -->
!!! screenshot "Agent sidebar → Chat tab → permission card"
    Capture a pending permission request with its command/file detail, **Details** expander, approve/deny actions, and **Always allow this action for this workspace**.

---

## 4. Review changes

Open the **Changes** tab to see the file changes the agent made in this session. From there you can open diffs, inspect the stat summary, and commit, keep, or revert changes.

![Agent sidebar → Changes tab](../assets/screenshots/agent/quick-start-changes.png)

---

## 5. Generate a commit message

1. Open the Source Control view (++ctrl+shift+g++) with your changes staged or unstaged.
2. Open the Command Palette and run **MRCode Agent: Generate Commit Messages**.
3. The agent analyses the working-tree diff and proposes one or more semantic, conventional commits grouped by logical change.
4. Copy the message you want (the command confirms **Commit message copied to clipboard**), or stop a long generation with **MRCode Agent: Stop Commit Message Generation**.

See [Git Commit Messages](git-commit-messages.md) for details.

![Command Palette → MRCode Agent: Generate Commit Messages result](../assets/screenshots/agent/quick-start-commit.png)

---

## Useful next steps

- Ask a side question with [Ask mode (`/btw`)](ask-mode-btw.md)
- Run **Fix with Agent**, **Explain with Agent**, or **Deep Plan with Agent** from the editor context menu
- Manage models, skills, MCP servers, and permissions in [Agent Center](agent-center.md)
- Tune [Auto Approve settings](permissions.md#auto-approve-settings) to reduce repeated prompts
