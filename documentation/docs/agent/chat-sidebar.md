---
title: Agent Sidebar
description: Tour the MRCode Agent sidebar — header actions, session bar, Chat, Ask, Changes, and Context tabs, messages, tool calls, and operations.
---

# Agent Sidebar

The Agent sidebar is the main working surface of MRCode Agent. It lives in the **MRCode Agent** Activity Bar container and contains Chat, Ask, Changes, Context, Todos, and Help tabs.

---

## Layout

```text
┌──────────────────────────────────────────┐
│ Tabs: Chat · Ask · Changes (n) · Ctx · Todos · Help │  ← header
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

![Agent sidebar → annotated layout](../assets/screenshots/agent/sidebar-layout.png)

---

## Header and actions

| Control | What it does |
|---|---|
| **Chat** | Conversation with the selected session |
| **Ask** | Ask mode / `/btw` side questions; shows in the composer |
| **Changes** | Change review for the current session, with a count badge when files changed |
| **Context** | Context inspector: context window usage, open editor tabs, attachments, skills, permissions, automatic context |
| **Todos** | Full todo list with progress summary, status counts, current task, priorities, and every task item |
| **Help** | Quick guide: tabs, MRC built-in slash commands, `mrc-*` workflow commands (`/mrc-debug`, `/mrc-deep-plan`, `/mrc-explain`, `/mrc-fix`, `/mrc-refactor`, `/mrc-review`), mentions, and shortcuts; also opened from the Help button in the composer tools row |
| **YOLO** badge | Visible when global YOLO Mode is enabled; click to manage Auto Approve settings |
| **New task** (plus) | Start a new session |
| **Sessions** (history) | Open the session list |
| **Fullscreen** | Expand or collapse the sidebar to a full-width panel |
| **More (⋯)** | Refresh sessions, Reload window, Fullscreen, Auto Approve settings, OpenCode Center, Stop server / Retry server |

When the sidebar is narrow, the header tab list collapses into a dropdown that shows the active tab and lists **Chat**, **Ask**, **Changes**, **Context**, and **Help**, so no tab is pushed off-screen. The composer tools row collapses into a **More tools** dropdown at narrow widths too.

---

## Session bar

- **Status indicator** — shows the agent status with a tooltip (for example ready state).
- **Session picker** — search sessions, switch sessions, and create a new session.
- **Rename**, **Archive**, **Delete**, and **Fork session** actions.
- **New session** button in the picker.

Sessions are stored by OpenCode, so they persist across window reloads and can be resumed later.

![Agent sidebar → session bar with the session picker open](../assets/screenshots/agent/session-bar.png)

---

## Chat tab

The Chat tab shows the conversation for the active session:

- **User and assistant messages** with markdown rendering, code blocks with syntax highlighting, and copy support.
- **Message usage** — assistant messages show token usage with the estimated cost beside it (calculated from the model catalog pricing when the server does not provide a positive cost).
- **Tool calls** grouped into activity groups; expand to see inputs and outputs.
- **Permission cards** for approvals, with details and always-allow actions.
- **Forms** rendered as modals for structured questions from the agent.
- **Todo list** and **operations panel** for shell commands and background work, including stopping running shells or subagents. The sticky todo bar at the top of the Chat tab can be collapsed/expanded from its header, and its **Open** button (or the **Todos** button beside **Review diff**) opens the full **Todos** tab with all task details.
- **Queued messages** — messages sent while a run is active are queued; cancel one from its queued row.
- **Retry / continue actions** — retry a failed message or continue a stopped run; plan sessions also offer a **Switch to Build mode and continue the plan** action.
- **Subagent view** — open a subagent's conversation without losing the main chat.

![Agent sidebar → Chat tab → expanded tool call](../assets/screenshots/agent/chat-tool-call.png)

![Agent sidebar → Chat tab → Operations / Todo section](../assets/screenshots/agent/chat-operations.png)

---

## Changes tab

The **Changes** tab is a **Change review** for the current session:

- **Agent changes** and **Files affected** summary stats.
- A list of changed files; click a file or the open-diff action to inspect the diff.
- Actions to commit, keep, or revert the session changes, and to clear the change set.

→ See [Git Commit Messages](git-commit-messages.md) and [Permissions](permissions.md) for related workflows.

![Agent sidebar → Changes tab with several changed files](../assets/screenshots/agent/changes-tab.png)

---

## Todos tab

The **Todos** tab shows the latest todo list recorded by the current session in full detail:

- Completion progress and counts for in-progress, pending, completed, and cancelled tasks.
- The current in-progress task highlighted separately.
- Every task in order with its status badge, optional priority badge, and full text.

## Context tab

The **Context** tab explains what the agent can use for the current task:

- **Context window** usage with a progress bar, health tone, and the estimated session cost beside the token count.
- **Included sources** — active session, open editor tabs, attached files, skills, and permissions/forms.
- **Automatic context** — what the agent includes on its own.

Use it when responses feel unfocused (context nearly full) or when you want to confirm which files and skills are attached.

![Agent sidebar → Context tab](../assets/screenshots/agent/context-tab.png)

---

## Ask tab

The **Ask** tab hosts `/btw` side questions. It has its own message list and uses the bottom composer; features that would change the conversation (attachments, mentions, shell mode, model switching, compacting) are disabled while Ask is active.

→ See [Ask mode (`/btw`)](ask-mode-btw.md).

---

## Next steps

- [Composer and commands](composer.md)
- [Agent Center](agent-center.md)
- [Permissions and Auto Approve](permissions.md)
