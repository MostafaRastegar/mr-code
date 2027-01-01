---
title: Agent Context Commands
description: Use MRCode Agent actions from the editor and Explorer context menus — Add to Chat, Fix, Explain, Review, Refactor, Debug, and Deep Plan.
---

# Agent Context Commands

MRCode Agent adds actions to the editor context menu and the Explorer file/folder context menu so you can send code to the agent with the right context already attached.

All actions open the Agent sidebar and pre-fill a structured prompt with the target file, the selected line range (when there is a selection), editor diagnostics, and the selected code. The prompt begins with the matching `mrc-*` skill command (for example `/mrc-fix`).

![Editor → right-click on a text selection → MRCode Agent group](../assets/screenshots/agent/context-menu-editor.png)

![Explorer → right-click a file → MRCode Agent group](../assets/screenshots/agent/context-menu-explorer.png)

---

## Commands reference

| Command | Palette title | Keybinding | Editor context menu | Explorer context menu | Terminal context menu |
|---|---|---|---|---|---|
| `mrc-agent.addSelectionToChat` | Add Selection to Chat | ++ctrl+alt+a++ (selection + text focus) | Yes (when a selection exists) | — | — |
| `mrc-agent.addFileToChat` | Add File to Chat | ++ctrl+alt+f++ (text focus) | Yes | — | — |
| `mrc-agent.addTerminalToChat` | Add Terminal Output to Chat | — | — | — | Yes |
| `mrc-agent.fixWithAgent` | Fix with Agent | — | Yes | Yes | — |
| `mrc-agent.explainWithAgent` | Explain with Agent | — | Yes | Yes | — |
| `mrc-agent.reviewWithAgent` | Review Code with Agent | — | Yes | Yes | — |
| `mrc-agent.refactorWithAgent` | Refactor with Agent | — | Yes | Yes | — |
| `mrc-agent.debugWithAgent` | Debug with Agent | — | Yes | Yes | — |
| `mrc-agent.deepPlanWithAgent` | Deep Plan with Agent | — | Yes | Yes | — |

On macOS, use ++cmd+alt+a++ and ++cmd+alt+f++ for the two add-to-chat shortcuts.

---

## Add Selection to Chat

Sends the selected text to the Agent sidebar as an attachment so you can ask your own question about it.

- Shortcut: select text in the editor and press ++ctrl+alt+a++.
- If nothing is selected, the extension shows **MRCode Agent: select some text to add to chat**.
- The prompt includes the file path (when available), language, and the selected snippet.

## Add File to Chat

Adds the current file to the Agent sidebar.

- Shortcut: ++ctrl+alt+f++.
- From the Explorer, the file/folder context menu only shows the six agent actions; use the editor command or palette for Add File to Chat.
- If no file is open, the extension shows **MRCode Agent: open a file to add to chat**.

## Add Terminal Output to Chat

Adds a live reference to the active MRCode integrated terminal so the agent can read logs, build errors, or test output on demand with the `read_terminal` tool. The terminal text is not pasted into your chat message.

- Run **MRCode Agent: Add Terminal Output to Chat** from the Command Palette or the terminal context menu, click the terminal button in the composer tools row, or type `/terminal` or `@terminal` in the composer.
- The agent calls `read_terminal` to read the active terminal buffer; selected terminal text is included separately when available.
- The tool returns the most recent 200 lines by default and can request up to 2000 lines. Pass `waitSeconds` to wait for new output, or call it repeatedly to follow a running command.
- If no terminal is open or its output is unavailable, the extension reports that clearly.

Use `/terminal <question>` to send a question with an `@terminal` reference attached. See [Composer → Live terminal output](composer.md#live-terminal-output).

## Fix, Explain, Review, Refactor, Debug, Deep Plan

These actions share the same flow:

1. Resolve the target from the active editor selection or the file/folder passed by the Explorer context menu.
2. Collect editor diagnostics for the target (up to 30 diagnostics, filtered to the selection when possible).
3. Open the Agent sidebar and pre-fill the composer with:
   - `/mrc-fix`, `/mrc-explain`, `/mrc-review`, `/mrc-refactor`, `/mrc-debug`, or `/mrc-deep-plan`
   - `Target: \`path\`` (with `(lines A-B)` for a selection)
   - `Scope: the entire target file is attached to this request.` when there is no selection
   - `Diagnostics (n):` lines with severity, range, source, code, and message
   - the selected snippet when a selection was used
4. Review the prompt in the composer and send it (or edit it first).

The composer tools row also provides quick-access buttons for **Debug with Agent** and **Deep Plan**, which insert `/mrc-debug` or `/mrc-deep-plan` into the composer at the cursor. The slash command runs the matching skill in the background, so no skill file is attached.

!!! note "Folders"
    Explorer actions require a file target. If you run an action on a folder, the extension shows **MRCode Agent: choose a file, not a folder**.

### What each action is for

| Action | Typical use |
|---|---|
| **Fix with Agent** | Fix a bug, diagnostic, or failing snippet |
| **Explain with Agent** | Explain selected code or a file |
| **Review Code with Agent** | Review code for correctness, regressions, and style |
| **Refactor with Agent** | Refactor while preserving behavior |
| **Debug with Agent** | Investigate a bug systematically and verify a fix |
| **Deep Plan with Agent** | Produce a detailed ordered implementation plan without editing files |

![Agent composer after running Fix with Agent on a selection](../assets/screenshots/agent/context-action-composer.png)

---

## Related

- [MRCode Agent skills](../agent/overview.md)
- [Agent sidebar](chat-sidebar.md)
- [Permissions and Auto Approve](permissions.md)
