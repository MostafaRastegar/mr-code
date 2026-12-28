---
title: Agent Context Commands
description: Use MRCode Agent actions from the editor and Explorer context menus — Add to Chat, Fix, Explain, Review, Refactor, Debug, and Deep Plan.
---

# Agent Context Commands

MRCode Agent adds actions to the editor context menu and the Explorer file/folder context menu so you can send code to the agent with the right context already attached.

All actions open the Agent sidebar and pre-fill a structured prompt with the target file, the selected line range (when there is a selection), editor diagnostics, and the selected code. The prompt begins with the matching `mrc-*` skill command (for example `/mrc-fix`).

<!-- SCREENSHOT: screenshots/agent/context-menu-editor.png -->
!!! screenshot "Editor → right-click on a text selection → MRCode Agent group"
    Capture the editor context menu with a selection active, showing **Add Selection to Chat**, **Add File to Chat**, and the **MRCode Agent** group with **Fix with Agent**, **Explain with Agent**, **Review Code with Agent**, **Refactor with Agent**, **Debug with Agent**, and **Deep Plan with Agent**.

<!-- SCREENSHOT: screenshots/agent/context-menu-explorer.png -->
!!! screenshot "Explorer → right-click a file → MRCode Agent group"
    Capture the Explorer context menu on a file showing the six agent actions.

---

## Commands reference

| Command | Palette title | Keybinding | Editor context menu | Explorer context menu |
|---|---|---|---|---|
| `mrc-agent.addSelectionToChat` | Add Selection to Chat | ++ctrl+alt+a++ (selection + text focus) | Yes (when a selection exists) | — |
| `mrc-agent.addFileToChat` | Add File to Chat | ++ctrl+alt+f++ (text focus) | Yes | — |
| `mrc-agent.fixWithAgent` | Fix with Agent | — | Yes | Yes |
| `mrc-agent.explainWithAgent` | Explain with Agent | — | Yes | Yes |
| `mrc-agent.reviewWithAgent` | Review Code with Agent | — | Yes | Yes |
| `mrc-agent.refactorWithAgent` | Refactor with Agent | — | Yes | Yes |
| `mrc-agent.debugWithAgent` | Debug with Agent | — | Yes | Yes |
| `mrc-agent.deepPlanWithAgent` | Deep Plan with Agent | — | Yes | Yes |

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

<!-- SCREENSHOT: screenshots/agent/context-action-composer.png -->
!!! screenshot "Agent composer after running Fix with Agent on a selection"
    Capture the composer pre-filled with `/mrc-fix`, the `Target:` line, `Diagnostics (n):` lines, and the selected code block, ready to send.

---

## Related

- [MRCode Agent skills](../agent/overview.md)
- [Agent sidebar](chat-sidebar.md)
- [Permissions and Auto Approve](permissions.md)
