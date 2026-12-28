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

<!-- SCREENSHOT: screenshots/agent/quick-start-empty.png -->
!!! screenshot "Agent sidebar → Chat tab → empty session"
    Capture the initial Chat tab with the session bar, empty message area, and composer visible.

---

## 2. Start a session and send a prompt

1. Click **New task** (plus icon) in the header or the **New session** button in the session bar.
2. Optionally pick the **agent** (for example Build or Plan), a **model**, and a **reasoning effort** from the composer controls.
3. Type your request in the composer and press ++enter++ to send.

While the agent works, the Chat tab streams text, tool calls, and any subagent activity. Queued follow-up messages show above the composer and can be cancelled before they run.

<!-- SCREENSHOT: screenshots/agent/quick-start-streaming.png -->
!!! screenshot "Agent sidebar → Chat tab with a running session"
    Capture a session mid-run: streamed assistant text, an expanded tool call, the activity/operations indicator, and the **Stop agent** button in the composer.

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

<!-- SCREENSHOT: screenshots/agent/quick-start-changes.png -->
!!! screenshot "Agent sidebar → Changes tab"
    Capture the **Change review** panel with the **Agent changes** and **Files affected** stats and a list of changed files with diff/open actions.

---

## 5. Generate a commit message

1. Open the Source Control view (++ctrl+shift+g++) with your changes staged or unstaged.
2. Open the Command Palette and run **MRCode Agent: Generate Commit Messages**.
3. The agent analyses the working-tree diff and proposes one or more semantic, conventional commits grouped by logical change.
4. Copy the message you want (the command confirms **Commit message copied to clipboard**), or stop a long generation with **MRCode Agent: Stop Commit Message Generation**.

See [Git Commit Messages](git-commit-messages.md) for details.

<!-- SCREENSHOT: screenshots/agent/quick-start-commit.png -->
!!! screenshot "Command Palette → MRCode Agent: Generate Commit Messages result"
    Capture the quick-pick/notification showing the generated commit message(s), or the Source Control view after pasting a generated message into the commit box.

---

## Useful next steps

- Ask a side question with [Ask mode (`/btw`)](ask-mode-btw.md)
- Run **Fix with Agent**, **Explain with Agent**, or **Deep Plan with Agent** from the editor context menu
- Manage models, skills, MCP servers, and permissions in [Agent Center](agent-center.md)
- Tune [Auto Approve settings](permissions.md#auto-approve-settings) to reduce repeated prompts
