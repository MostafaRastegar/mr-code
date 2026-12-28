---
title: Screenshots Guide
description: How screenshot placeholders work in the MRCode documentation and the full list of screenshots to capture.
---

# Screenshots Guide

Many documentation pages contain **screenshot placeholders** instead of final images. This page explains the convention and lists every screenshot that needs to be captured.

---

## Placeholder convention

A placeholder looks like this in Markdown:

```markdown
<!-- SCREENSHOT: screenshots/agent/chat-sidebar.png -->
!!! screenshot "Activity Bar → Agent icon → Chat tab with a running session"
    Capture the streaming text, an expanded tool call, and the Stop button.
```

- The **file name** after `SCREENSHOT:` is the target path relative to `documentation/docs/assets/`.
- The **admonition title** tells you where in the UI to go (the exact feature/route).
- The **body** explains what must be visible in the capture.

The custom `screenshot` admonition is styled in `documentation/stylesheets/extra.css` and renders as a yellow camera box, so the site builds cleanly while screenshots are pending.

---

## How to add a screenshot

1. Capture the feature following the placeholder instruction.
2. Save the image as PNG (or WebP/JPEG) at `documentation/docs/assets/<path>`, for example `documentation/docs/assets/screenshots/agent/chat-sidebar.png`.
3. Replace the placeholder block with a normal image using a path relative to the page:

    ```markdown
    ![Agent sidebar with a running session]({ '../assets/screenshots/agent/chat-sidebar.png' })
    ```

    From a page one folder deep (for example `agent/chat-sidebar.md`), the relative path is `../assets/screenshots/...`; from `user-guide/` use `../assets/...`. From the root `index.md`, use `assets/screenshots/...`.
4. Rebuild and check the page: `mkdocs build --strict` (from `documentation/`).

!!! tip "Image checklist"
    - Use the default dark theme unless the placeholder says otherwise.
    - Capture at 2× scale on HiDPI displays or at least 1440 px wide for full-window shots.
    - Blur or replace any secrets, tokens, and personal paths.
    - Crop to the relevant region for sidebar/menu shots; keep the full window for layout shots.

---

## Pending screenshots

| File under `assets/` | Page | Where to capture | What to show |
|---|---|---|---|
| `screenshots/agent/agent-center-overview.png` | `agent/agent-center.md` | Agent Center → Overview tab | Capture the full Agent Center dialog with the header status (`ready · <version>`), the tab strip, and the Overview summary cards. |
| `screenshots/agent/agent-center-models.png` | `agent/agent-center.md` | Agent Center → Models tab | Capture the Models tab with the provider/model list. If possible, show the scope toggle and an enabled/disabled model switch. |
| `screenshots/agent/agent-center-skills.png` | `agent/agent-center.md` | Agent Center → Skills tab | Capture the Skills tab with skill rows and the enable/disable toggle, including any policy-disabled skill shown from config. |
| `screenshots/agent/agent-center-mcp.png` | `agent/agent-center.md` | Agent Center → MCP tab | Capture the MCP tab with servers showing different status labels (for example connected and failed/needs auth) and their configuration summary. |
| `screenshots/agent/agent-center-permissions.png` | `agent/agent-center.md` | Agent Center → Permissions tab | Capture the Permissions tab showing the global feature switches (Use the browser, Use MCP servers, Enable notifications), saved workspace permissions, and the permission explanation section. |
| `screenshots/agent/sidebar-layout.png` | `agent/chat-sidebar.md` | Agent sidebar → annotated layout | Capture the full sidebar and annotate the header tabs, session bar, active conversation, and composer. Use arrows/labels for each region. |
| `screenshots/agent/session-bar.png` | `agent/chat-sidebar.md` | Agent sidebar → session bar with the session picker open | Capture the open session list showing search, session titles, statuses, and the rename/archive/delete/fork icons on a session row. |
| `screenshots/agent/context-action-composer.png` | `agent/context-commands.md` | Agent composer after running Fix with Agent on a selection | Capture the composer pre-filled with `/mrc-fix`, the `Target:` line, `Diagnostics (n):` lines, and the selected code block, ready to send. |
| `screenshots/agent/setup-not-connected.png` | `agent/installation.md` | Activity Bar → MRCode Agent → setup panel when OpenCode is not ready | Capture the **Connect MRC Agent** panel showing the detection result, the install hint, and the **Provider & model setup** guidance. |
| `screenshots/agent/permission-card.png` | `agent/permissions.md` | Agent sidebar → Chat tab → permission card | Capture a permission request card showing the command/file details, **Details** expander, allow/deny buttons, and **Always allow this action for this workspace**. |
| `screenshots/agent/workspace-permissions-menu.png` | `agent/permissions.md` | Agent sidebar header → Workspace permissions menu | Capture the open Workspace permissions popover with the rule form, saved rules list, and delete buttons. |
| `screenshots/agent/auto-approve-permissions-tab.png` | `agent/permissions.md` | Agent Center → Permissions tab (opened from Agent header → ⋯ → Auto Approve settings) | Capture the Permissions tab with the feature switches visible and, if possible, the YOLO badge in the agent header next to it. |
| `screenshots/agent/quick-start-permission.png` | `agent/quick-start.md` | Agent sidebar → Chat tab → permission card | Capture a pending permission request with its command/file detail, **Details** expander, approve/deny actions, and **Always allow this action for this workspace**. |
| `screenshots/agent/troubleshooting-setup.png` | `agent/troubleshooting.md` | Agent sidebar → setup panel with an error or detection failure | Capture the setup panel showing the detection result and error banner, plus the header **⋯** menu with **Retry server**. |
| `screenshots/extensions/installing-progress.png` | `extensions/installing-extensions.md` | Extensions view → install in progress | Capture the moment after clicking **Install** on a Marketplace card: the button showing **Installing…** and the info banner after completion (for example `Installed Git History v1.0.0`). |
| `screenshots/extensions/recommended-python.png` | `extensions/recommended-extensions.md` | Editor with a Python file, Problems panel showing BasedPyright diagnostics, and status bar language mode set to Python | Capture a Python file with an intentional type error so the Problems panel and inline squiggles are visible. |
| `screenshots/browser/browser-local-folder.png` | `getting-started/browser-mode.md` | Browser → Chrome/Edge at localhost:1420 → Open Folder picks a real folder | Capture the browser window with a local folder open in Explorer, a file being edited, and the status bar showing a local browser workspace. |
| `screenshots/browser/browser-open-folder.png` | `getting-started/browser-mode.md` | Browser → Explorer → Open Folder action and folder picker | Capture the Open Folder button in the Explorer toolbar and the browser directory picker (or the OPFS fallback notice if applicable). |
| `screenshots/browser/remote-dialog-browser.png` | `getting-started/browser-mode.md` | Browser → Explorer plug icon or status bar Offline → Remote server dialog | Capture the remote dialog with Server URL, Access token, Connect button, and Server folder path. |
| `screenshots/getting-started/quick-start-browser.png` | `getting-started/quick-start.md` | Browser → Open Folder → local folder in Explorer | Capture the browser editor with a local folder opened through the File System Access picker. |
| `screenshots/getting-started/quick-start-remote.png` | `getting-started/quick-start.md` | Remote server dialog connected and a remote terminal running | Capture the Remote server dialog with a connected server and the Terminal panel open on a remote workspace. |
| `screenshots/remote/remote-connected.png` | `getting-started/remote-server.md` | Status bar connected to a remote server and Explorer showing a remote folder | Capture the status bar remote indicator showing the connected server URL/workspace and the Explorer with the remote workspace root. |
| `screenshots/remote/terminal-remote.png` | `getting-started/remote-server.md` | Remote workspace → Terminal panel with a running remote PTY terminal | Capture an integrated terminal running a command on the remote host, with the remote indicator in the status bar. |
| `screenshots/guides/remote-ssh-workspace.png` | `guides/remote-ssh.md` | Remote workspace → Explorer remote folder + terminal + Git changes | Capture a remote workspace with remote Explorer, running terminal, and Source Control changes visible. |
| `screenshots/user-guide/debug-view.png` | `user-guide/debugging.md` | Activity Bar → Run and Debug → launch configuration selected and a paused session | Capture the Run and Debug sidebar with Variables, Watch, Call Stack, Breakpoints, and the debug toolbar at the top of the editor. |
| `screenshots/user-guide/debug-breakpoint.png` | `user-guide/debugging.md` | Editor gutter → breakpoint dot and paused execution line highlight | Capture the editor with a red breakpoint dot in the gutter and the current paused line highlighted. |
| `screenshots/user-guide/editor-intellisense.png` | `user-guide/editor-features.md` | Editor → typing a symbol → IntelliSense suggestion widget | Capture the autocomplete dropdown with documentation and a highlighted suggestion. |
| `screenshots/user-guide/git-diff-view.png` | `user-guide/git-integration.md` | Source Control → click a changed file → side-by-side diff view | Capture the diff viewer showing HEAD vs working-tree changes with green/red highlights. |
| `screenshots/ui/layout-presets.png` | `user-guide/layouts.md` | Title bar → layout preset buttons and a three-column layout | Capture the title bar preset buttons and the editor area with three columns (each with an open file), plus the drag handles between columns. |
| `screenshots/ui/multi-column-drag.png` | `user-guide/layouts.md` | Dragging a tab to create a new column | Capture the moment a tab is dragged to the editor edge, showing the drop target highlight. |
| `screenshots/user-guide/multi-root-workspace.png` | `user-guide/multi-root-workspaces.md` | Explorer → Add Folder to Workspace → two roots listed | Capture the Explorer with two workspace root folders expanded. |
| `screenshots/user-guide/themes-picker.png` | `user-guide/themes-and-appearance.md` | Command Palette → theme picker showing built-in and extension themes | Capture the theme selection list (MRCode Dark/Light, High Contrast, extension themes) with preview. |

---

## Generating the audit script

To check whether any placeholders remain:

```bash
cd documentation/docs
grep -rn "SCREENSHOT:" --include="*.md" . | grep -v contributing/screenshots.md
```

When every placeholder has been replaced, this list can be removed and the `screenshot` admonition style kept for future placeholders.
