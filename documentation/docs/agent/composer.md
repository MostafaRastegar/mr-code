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
| **Mention (`@`)** | Mention a file, folder, skill, or agent; disabled in Ask mode |
| **Shell mode** | Run a shell command instead of a prompt; disabled in Ask mode |
| **Reference terminal** | Insert an `@terminal` reference so the agent can read the active integrated terminal's live buffer on demand; disabled in Shell mode and Ask mode |
| **OpenCode Center** | Open the Agent Center panel |
| **Help** (question mark) | Open the Help tab with the quick guide |
| **Debug with Agent** (bug) | Insert `/mrc-debug` into the composer |
| **Deep Plan** (checklist) | Insert `/mrc-deep-plan` into the composer |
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
| `/terminal` | Insert a live `@terminal` reference to the active integrated terminal into the prompt |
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
- **Folders** — search workspace folders and insert a mention; the folder path itself is attached (`file://` directory URI) instead of its contents
- **Skills** — skills discovered from OpenCode, attached to the prompt as `skills: [{ id, name }]`
- **Agents** — switch the agent for the prompt or session

Mentions appear as removable chips above the text area. Folder mentions use a folder chip and keep the trailing slash in the inserted `@path/` reference.

![Agent composer → type `@` to open the mention picker](../assets/screenshots/agent/composer-mentions.png)

---

## Attachments

Click the paperclip to attach files from disk. Attached files appear as removable chips and are included in the prompt context. Attachment and mention controls are disabled in Ask mode because side questions must not modify the conversation.

The composer tools row also has a **Help** button (question mark) that opens the **Help** tab with the quick guide (tabs, MRC commands, mentions, and shortcuts). The bug and checklist buttons insert `/mrc-debug` and `/mrc-deep-plan` into the composer at the cursor. The slash command runs the matching skill in the background, so no skill file is attached.

When the sidebar is narrow, the composer tools row collapses its buttons into a **More tools** (⋯) dropdown so every control stays reachable. The header tabs use the same behavior: when the tab bar no longer fits, it collapses into a dropdown showing the active tab and all other tabs (Chat, Ask, Changes, Context, Help).

---

## Shell mode

Toggle **Shell mode** to run a command in the integrated terminal context instead of sending a chat prompt. Shell mode is disabled in Ask mode.

---

## Live terminal output

The agent reads terminal output on demand through the `read_terminal` tool instead of pasting large terminal text into chat:

- Click **Reference terminal** in the composer tools row (or choose **MRCode Agent: Add Terminal Output to Chat** from the Command Palette / terminal context menu) to add an `@terminal` reference to the prompt.
- Type `/terminal` or `@terminal` in the composer to add the same reference. The reference stays compact in the chat and tells the agent to use `read_terminal` for the latest output.
- Use `/terminal <question>` to send a question with an `@terminal` reference attached.
- During a run, the agent calls `read_terminal` to inspect the active terminal buffer (up to 2000 recent lines, default 200). Pass `waitSeconds` (up to 30) to wait until new output arrives, and call it repeatedly to follow long-running logs.

Snapshots come from the live xterm.js buffer in MRCode, and from the active terminal buffer in Visual Studio Code (using the built-in terminal selection/copy commands). Output is truncated and marks when truncated. When no terminal is open or output is unavailable, the Agent shows a visible notification and leaves your composer text intact. Terminal watching is tool-driven: the agent can wait for the next change during a run, but new logs are not pushed to the agent after it finishes its turn.

<!-- SCREENSHOT: screenshots/agent/composer-terminal-output.png -->
!!! screenshot "Activity Bar → MRCode Agent → Chat → composer tools row → Add terminal output button"
    The composer tools row with the **Add terminal output** button visible and a terminal output block inserted into the prompt.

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
