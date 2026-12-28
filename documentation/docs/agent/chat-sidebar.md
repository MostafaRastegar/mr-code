---
title: Agent Sidebar
description: Tour the MRCode Agent sidebar — header actions, session bar, Chat, Ask, Changes, and Context tabs, messages, tool calls, and operations.
---

# Agent Sidebar

The Agent sidebar is the main working surface of MRCode Agent. It lives in the **MRCode Agent** Activity Bar container and contains four tabs.

---

## Layout

```text
┌──────────────────────────────────────────┐
│ Tabs: Chat · Ask · Changes (n) · Context │  ← header
│ Actions: YOLO badge · New · History · ⋯  │
├──────────────────────────────────────────┤
│ Session bar: agent status · session picker│
├──────────────────────────────────────────┤
│                                          │
│  Conversation / Changes / Context        │  ← active tab
│                                          │
├──────────────────────────────────────────┤
│ Composer: attachments, prompt, controls   │
└──────────────────────────────────────────┘
```

<!-- SCREENSHOT: screenshots/agent/sidebar-layout.png -->
!!! screenshot "Agent sidebar → annotated layout"
    Capture the full sidebar and annotate the header tabs, session bar, active conversation, and composer. Use arrows/labels for each region.

---

## Header and actions

| Control | What it does |
|---|---|
| **Chat** | Conversation with the selected session |
| **Ask** | Ask mode / `/btw` side questions; shows in the composer |
| **Changes** | Change review for the current session, with a count badge when files changed |
| **Context** | Context inspector: context window usage, open editor tabs, attachments, skills, permissions, automatic context |
| **YOLO** badge | Visible when global YOLO Mode is enabled; click to manage Auto Approve settings |
| **New task** (plus) | Start a new session |
| **Sessions** (history) | Open the session list |
| **Fullscreen** | Expand or collapse the sidebar to a full-width panel |
| **More (⋯)** | Refresh sessions, Reload window, Fullscreen, Auto Approve settings, OpenCode Center, Stop server / Retry server |

---

## Session bar

- **Status indicator** — shows the agent status with a tooltip (for example ready state).
- **Session picker** — search sessions, switch sessions, and create a new session.
- **Rename**, **Archive**, **Delete**, and **Fork session** actions.
- **New session** button in the picker.

Sessions are stored by OpenCode, so they persist across window reloads and can be resumed later.

<!-- SCREENSHOT: screenshots/agent/session-bar.png -->
!!! screenshot "Agent sidebar → session bar with the session picker open"
    Capture the open session list showing search, session titles, statuses, and the rename/archive/delete/fork icons on a session row.

---

## Chat tab

The Chat tab shows the conversation for the active session:

- **User and assistant messages** with markdown rendering, code blocks with syntax highlighting, and copy support.
- **Tool calls** grouped into activity groups; expand to see inputs and outputs.
- **Permission cards** for approvals, with details and always-allow actions.
- **Forms** rendered as modals for structured questions from the agent.
- **Todo list** and **operations panel** for shell commands and background work, including stopping running shells or subagents.
- **Queued messages** — messages sent while a run is active are queued; cancel one from its queued row.
- **Retry / continue actions** — retry a failed message or continue a stopped run; plan sessions also offer a **Switch to Build mode and continue the plan** action.
- **Subagent view** — open a subagent's conversation without losing the main chat.

<!-- SCREENSHOT: screenshots/agent/chat-tool-call.png -->
!!! screenshot "Agent sidebar → Chat tab → expanded tool call"
    Capture an expanded tool-call activity group showing the tool name, arguments, output, and the surrounding assistant message.

<!-- SCREENSHOT: screenshots/agent/chat-operations.png -->
!!! screenshot "Agent sidebar → Chat tab → Operations / Todo section"
    Capture the **Operations** panel with a running or completed shell command (including the **Toggle live output** and **Kill shell command** actions) and the todo list if present.

---

## Changes tab

The **Changes** tab is a **Change review** for the current session:

- **Agent changes** and **Files affected** summary stats.
- A list of changed files; click a file or the open-diff action to inspect the diff.
- Actions to commit, keep, or revert the session changes, and to clear the change set.

→ See [Git Commit Messages](git-commit-messages.md) and [Permissions](permissions.md) for related workflows.

<!-- SCREENSHOT: screenshots/agent/changes-tab.png -->
!!! screenshot "Agent sidebar → Changes tab with several changed files"
    Capture the Change review panel with the stats row, multiple file rows, and the open-diff control.

---

## Context tab

The **Context** tab explains what the agent can use for the current task:

- **Context window** usage with a progress bar and health tone.
- **Included sources** — active session, open editor tabs, attached files, skills, and permissions/forms.
- **Automatic context** — what the agent includes on its own.

Use it when responses feel unfocused (context nearly full) or when you want to confirm which files and skills are attached.

<!-- SCREENSHOT: screenshots/agent/context-tab.png -->
!!! screenshot "Agent sidebar → Context tab"
    Capture the Context inspector with the context window bar, included sources rows, and automatic context section.

---

## Ask tab

The **Ask** tab hosts `/btw` side questions. It has its own message list and uses the bottom composer; features that would change the conversation (attachments, mentions, shell mode, model switching, compacting) are disabled while Ask is active.

→ See [Ask mode (`/btw`)](ask-mode-btw.md).

---

## Next steps

- [Composer and commands](composer.md)
- [Agent Center](agent-center.md)
- [Permissions and Auto Approve](permissions.md)
