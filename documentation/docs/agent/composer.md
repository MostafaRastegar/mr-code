---
title: Composer and Commands
description: Use the MRCode Agent composer — slash commands, @ mentions, attachments, shell mode, model and effort selection, context usage, queueing, and compaction.
---

# Composer and Commands

The composer sits at the bottom of the Agent sidebar and is used by both **Chat** and **Ask** tabs (Ask disables conversation-changing controls). Drag its top edge to resize it.

![Agent sidebar → composer with attachments and a typed prompt](../assets/screenshots/agent/composer.png)

---

## Composer controls

| Control | What it does |
|---|---|
| **Send / Stop** | Sends the prompt, or stops the current agent run while busy |
| **Workspace permissions** | Open workspace Auto Approve permission toggles |
| **Commands (`/`)** | Opens the slash-command picker |
| **Attach files** (paperclip) | Attach files from disk; disabled in Ask mode |
| **Mention (`@`)** | Mention a file, skill, or agent; disabled in Ask mode |
| **Shell mode** | Run a shell command instead of a prompt; disabled in Ask mode |
| **OpenCode Center** | Open the Agent Center panel |
| **Help** (question mark) | Open the Help tab with the quick guide |
| **Debug with Agent** (bug) | Insert `/mrc-debug` into the composer and attach the `mrc-debug` skill when available |
| **Deep Plan** (checklist) | Insert `/mrc-deep-plan` into the composer and attach the `mrc-deep-plan` skill when available |
| **Compact session** | Summarize/compact the current session context; disabled in Ask mode |
| **Context usage** | Shows token usage, the estimated session cost, and a breakdown tooltip |
| **Model** | Pick a model or provider for this session; disabled in Ask mode |
| **Reasoning effort** | Choose the effort variant for the model; disabled in Ask mode |

---

## Slash commands

Type `/` at the start of a line to open the command picker. Built-in commands:

| Command | Description |
|---|---|
| `/new` | Start a new agent session |
| `/btw` | Ask a quick side question (Ask mode) without changing the conversation |
| `/compact` | Compact the current session context |
| `/fork` | Create a copy of the current session |
| `/abort` | Stop the current agent run |
| `/center` | Open the Agent Center |

The picker also lists commands exposed by the OpenCode server (for example commands from prompts, skills, or configured integrations). Typing filters the list; press ++enter++ to insert.

![Agent composer → type `/` to open the slash-command picker](../assets/screenshots/agent/composer-slash-commands.png)

---

## `@` mentions

Type `@` to mention:

- **Files** — search workspace files and insert a mention; the file is provided as context
- **Skills** — skills discovered from OpenCode, attached to the prompt as `skills: [{ id, name }]`
- **Agents** — switch the agent for the prompt or session

Mentions appear as removable chips above the text area.

![Agent composer → type `@` to open the mention picker](../assets/screenshots/agent/composer-mentions.png)

---

## Attachments

Click the paperclip to attach files from disk. Attached files appear as removable chips and are included in the prompt context. Attachment and mention controls are disabled in Ask mode because side questions must not modify the conversation.

The composer tools row also has a **Help** button (question mark) that opens the **Help** tab with the quick guide (tabs, MRC commands, mentions, and shortcuts). The bug and checklist buttons insert `/mrc-debug` and `/mrc-deep-plan` into the composer at the cursor and attach the matching skill when it is available in the skill list.

When the sidebar is narrow, the composer tools row collapses its buttons into a **More tools** (⋯) dropdown so every control stays reachable. The header tabs use the same behavior: when the tab bar no longer fits, it collapses into a dropdown showing the active tab and all other tabs (Chat, Ask, Changes, Context, Help).

---

## Shell mode

Toggle **Shell mode** to run a command in the integrated terminal context instead of sending a chat prompt. Shell mode is disabled in Ask mode.

---

## Model and reasoning effort

- **Model** — opens a searchable list of models grouped by provider (`Search models or providers…`). Selection applies to the current session.
- **Reasoning effort** — choose among the effort variants supported by the selected model.
- With `mrc-agent.isolateAgentProfiles` enabled, the model and effort are stored per agent; manage these in **Agent Center → Agent Profiles**.
- The composer's context counter shows used/limit tokens together with the estimated session cost. Costs are estimated from the active model's per-million-token pricing when OpenCode reports zero cost.

![Agent composer → model picker open](../assets/screenshots/agent/composer-model-picker.png)

---

## Queueing and stopping

While a run is active:

- Sending another message queues it; queued messages appear above the composer with a cancel action.
- **Stop agent** aborts the run.
- Some agents keep working in the background (for example plan/background tasks); the UI indicates running background work.

---

## Next steps

- [Agent sidebar](chat-sidebar.md)
- [Ask mode (`/btw`)](ask-mode-btw.md)
- [Agent Center](agent-center.md)
