---
title: Ask Mode (/btw)
description: Ask quick side questions with /btw in MRCode Agent without changing the main conversation.
---

# Ask Mode (`/btw`)

**Ask mode** lets you ask a quick side question from the current session context without adding it to the main conversation or changing what the agent is working on.

---

## Open Ask mode

There are two ways to start:

1. Type `/btw` in the composer and send your question, or
2. Click the **Ask** tab in the Agent sidebar header.

The Ask tab shows its own message list (labelled **Ask**) and uses the bottom composer. The main **Chat** tab keeps the normal conversation untouched.

<!-- SCREENSHOT: screenshots/agent/ask-mode-btw.png -->
!!! screenshot "Agent sidebar → Ask tab with a side question and answer"
    Capture the **Ask** tab: the **Ask** heading, the side-question conversation (`You` / `Ask` messages), the clear-chat button, and the composer at the bottom.

---

## What is different in Ask mode

Ask questions are generated as side questions from the current session — they can reference what you were already working on, but they do not mutate the conversation or workspace.

While Ask mode is active, the following composer features are disabled:

| Disabled control | Reason |
|---|---|
| **Attachments** | Side questions do not add context to the session |
| **Mentions (`@`)** | Same — no new file/skill/agent references |
| **Shell mode** | Ask mode only answers questions |
| **Model / reasoning effort** | The side question uses the current session model |
| **Compact session** | Compacting changes the main session context |

Tooltips in the composer explain the disabled state, for example *Attachments are disabled in Ask mode*.

---

## Clear and return

- **Clear side-question chat** (trash icon in the Ask panel header) removes the Ask history.
- Click the **Chat** tab to return to the normal conversation and resume work.
- The `/btw` command is also available from the slash-command picker in the Chat composer.

<!-- SCREENSHOT: screenshots/agent/ask-mode-disabled-controls.png -->
!!! screenshot "Ask mode composer with disabled controls"
    Capture the composer while the Ask tab is active, showing disabled attachment/mention/shell/model controls and their tooltips.

---

## When to use it

- Quickly check an API or explain a line without polluting the task conversation.
- Ask "what does this error mean?" while the agent is mid-task.
- Explore alternatives before committing to a plan.

For full-context work that should affect the conversation, use the **Chat** tab instead.

---

## Next steps

- [Agent sidebar](chat-sidebar.md)
- [Composer and commands](composer.md)
- [Context commands](context-commands.md)
