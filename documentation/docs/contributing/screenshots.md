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
| `screenshots/agent/ask-mode-btw.png` | `agent/ask-mode-btw.md` | Agent sidebar → Ask tab with a side question and answer | Capture the **Ask** tab: the **Ask** heading, the side-question conversation (`You` / `Ask` messages), the clear-chat button, and the composer at the bottom. |
| `screenshots/agent/ask-mode-disabled-controls.png` | `agent/ask-mode-btw.md` | Ask mode composer with disabled controls | Capture the composer while the Ask tab is active, showing disabled attachment/mention/shell/model controls and their tooltips. |
| `screenshots/agent/sidebar-layout.png` | `agent/chat-sidebar.md` | Agent sidebar → annotated layout | Capture the full sidebar and annotate the header tabs, session bar, active conversation, and composer. Use arrows/labels for each region. |
| `screenshots/agent/session-bar.png` | `agent/chat-sidebar.md` | Agent sidebar → session bar with the session picker open | Capture the open session list showing search, session titles, statuses, and the rename/archive/delete/fork icons on a session row. |
| `screenshots/agent/chat-tool-call.png` | `agent/chat-sidebar.md` | Agent sidebar → Chat tab → expanded tool call | Capture an expanded tool-call activity group showing the tool name, arguments, output, and the surrounding assistant message. |
| `screenshots/agent/chat-operations.png` | `agent/chat-sidebar.md` | Agent sidebar → Chat tab → Operations / Todo section | Capture the **Operations** panel with a running or completed shell command (including the **Toggle live output** and **Kill shell command** actions) and the todo list if present. |
| `screenshots/agent/changes-tab.png` | `agent/chat-sidebar.md` | Agent sidebar → Changes tab with several changed files | Capture the Change review panel with the stats row, multiple file rows, and the open-diff control. |
| `screenshots/agent/context-tab.png` | `agent/chat-sidebar.md` | Agent sidebar → Context tab | Capture the Context inspector with the context window bar, included sources rows, and automatic context section. |
| `screenshots/agent/composer.png` | `agent/composer.md` | Agent sidebar → composer with attachments and a typed prompt | Capture the composer showing the text area, controls row, and (if possible) the attachment chip and model/effort selectors. |
| `screenshots/agent/composer-slash-commands.png` | `agent/composer.md` | Agent composer → type `/` to open the slash-command picker | Capture the command picker showing the built-in commands (`/new`, `/btw`, `/compact`, `/fork`, `/abort`, `/center`) and any OpenCode commands. |
| `screenshots/agent/composer-mentions.png` | `agent/composer.md` | Agent composer → type `@` to open the mention picker | Capture the mention picker with file/skill/agent suggestions and a selected mention chip in the composer. |
| `screenshots/agent/composer-model-picker.png` | `agent/composer.md` | Agent composer → model picker open | Capture the model picker with the search box, provider grouping, and the selected model highlighted. |
| `screenshots/agent/context-menu-editor.png` | `agent/context-commands.md` | Editor → right-click on a text selection → MRCode Agent group | Capture the editor context menu with a selection active, showing **Add Selection to Chat**, **Add File to Chat**, and the **MRCode Agent** group with **Fix with Agent**, **Explain with Agent**, **Review Code with Agent**, **Refactor with Agent**, **Debug with Agent**, and **Deep Plan with Agent**. |
| `screenshots/agent/context-menu-explorer.png` | `agent/context-commands.md` | Explorer → right-click a file → MRCode Agent group | Capture the Explorer context menu on a file showing the six agent actions. |
| `screenshots/agent/context-action-composer.png` | `agent/context-commands.md` | Agent composer after running Fix with Agent on a selection | Capture the composer pre-filled with `/mrc-fix`, the `Target:` line, `Diagnostics (n):` lines, and the selected code block, ready to send. |
| `screenshots/agent/git-commit-messages.png` | `agent/git-commit-messages.md` | Command Palette → MRCode Agent: Generate Commit Messages → generated commit suggestions | Capture the picker/notification with multiple generated commit messages, or the Source Control commit box after pasting one. Include the working-tree changes it was generated from if possible. |
| `screenshots/agent/git-commit-source-control.png` | `agent/git-commit-messages.md` | Source Control view with working-tree changes and a generated commit message pasted in the message box | Capture the Source Control view with staged/unstaged files and the commit message box filled from a generated message. |
| `screenshots/agent/setup-not-connected.png` | `agent/installation.md` | Activity Bar → MRCode Agent → setup panel when OpenCode is not ready | Capture the **Connect MRC Agent** panel showing the detection result, the install hint, and the **Provider & model setup** guidance. |
| `screenshots/agent/connected-ready.png` | `agent/installation.md` | Activity Bar → MRCode Agent → ready state | Capture the sidebar after connection: the session bar is visible, the composer is enabled, and the status shows the OpenCode version. |
| `screenshots/agent/sidebar-overview.png` | `agent/overview.md` | Activity Bar → MRCode Agent icon → Agent sidebar | Capture the whole Agent sidebar with the tabs **Chat / Ask / Changes / Context**, the session bar, a conversation with at least one tool call, and the composer at the bottom. |
| `screenshots/agent/permission-card.png` | `agent/permissions.md` | Agent sidebar → Chat tab → permission card | Capture a permission request card showing the command/file details, **Details** expander, allow/deny buttons, and **Always allow this action for this workspace**. |
| `screenshots/agent/workspace-permissions-menu.png` | `agent/permissions.md` | Agent sidebar header → Workspace permissions menu | Capture the open Workspace permissions popover with the rule form, saved rules list, and delete buttons. |
| `screenshots/agent/auto-approve-permissions-tab.png` | `agent/permissions.md` | Agent Center → Permissions tab (opened from Agent header → ⋯ → Auto Approve settings) | Capture the Permissions tab with the feature switches visible and, if possible, the YOLO badge in the agent header next to it. |
| `screenshots/agent/quick-start-empty.png` | `agent/quick-start.md` | Agent sidebar → Chat tab → empty session | Capture the initial Chat tab with the session bar, empty message area, and composer visible. |
| `screenshots/agent/quick-start-streaming.png` | `agent/quick-start.md` | Agent sidebar → Chat tab with a running session | Capture a session mid-run: streamed assistant text, an expanded tool call, the activity/operations indicator, and the **Stop agent** button in the composer. |
| `screenshots/agent/quick-start-permission.png` | `agent/quick-start.md` | Agent sidebar → Chat tab → permission card | Capture a pending permission request with its command/file detail, **Details** expander, approve/deny actions, and **Always allow this action for this workspace**. |
| `screenshots/agent/quick-start-changes.png` | `agent/quick-start.md` | Agent sidebar → Changes tab | Capture the **Change review** panel with the **Agent changes** and **Files affected** stats and a list of changed files with diff/open actions. |
| `screenshots/agent/quick-start-commit.png` | `agent/quick-start.md` | Command Palette → MRCode Agent: Generate Commit Messages result | Capture the quick-pick/notification showing the generated commit message(s), or the Source Control view after pasting a generated message into the commit box. |
| `screenshots/agent/troubleshooting-setup.png` | `agent/troubleshooting.md` | Agent sidebar → setup panel with an error or detection failure | Capture the setup panel showing the detection result and error banner, plus the header **⋯** menu with **Retry server**. |
| `screenshots/extensions/extensions-marketplace.png` | `extensions/installing-extensions.md` | Extensions view → Marketplace tab → MRCode Marketplace source | Capture the Extensions view with the Marketplace tab active and the MRCode Marketplace source selected, showing several repository extension cards with icons, descriptions, versions, category tags, and **Install** buttons. |
| `screenshots/extensions/vscode-marketplace-results.png` | `extensions/installing-extensions.md` | Extensions view → Marketplace tab → VS Code Marketplace source | Capture the VS Code Marketplace source with a search query such as `python` typed, showing result cards with ratings, install counts, and the **Install** button. |
| `screenshots/extensions/installing-progress.png` | `extensions/installing-extensions.md` | Extensions view → install in progress | Capture the moment after clicking **Install** on an MRCode Marketplace card: the button showing **Installing…** and the info banner after completion (for example `Installed Git History v1.0.0`). Also capture the same state in the VS Code Marketplace source if possible. |
| `screenshots/extensions/import-from-vscode.png` | `extensions/installing-extensions.md` | Extensions view → Installed tab → Import from VS Code panel | Capture the import panel listing detected VS Code extensions with checkboxes, the filter search box, and the Import/Clear selection buttons. |
| `screenshots/extensions/extensions-installed.png` | `extensions/managing-extensions.md` | Extensions view → Installed tab | Capture the Installed tab with several extensions listed, showing each extension's icon, name, `publisher.name` ID, version, and the **Active** / **Inactive** status label. |
| `screenshots/extensions/managing-update-button.png` | `extensions/managing-extensions.md` | Extensions view → Installed tab with an outdated extension | Capture an installed extension showing the **Update** badge, the latest version next to the installed version, and the **Update to vX** button. |
| `screenshots/extensions/extensions-marketplace.png` | `extensions/marketplace.md` | Extensions view → Marketplace tab → MRCode Marketplace source | Capture the Marketplace tab with the **MRCode Marketplace** source selected, the source switcher, search box, **Refresh** button, category chips, and several extension cards with **Install** buttons. |
| `screenshots/extensions/mrcode-marketplace-updates.png` | `extensions/marketplace.md` | Extensions view → Marketplace tab with update available and the Installed tab Update button | Capture a repository extension with the **Update** badge and **Update to vX** button in the Marketplace source, plus an outdated installed extension with the same update button in the Installed tab. |
| `screenshots/extensions/marketplace-results.png` | `extensions/marketplace.md` | Extensions view → Marketplace tab → VS Code Marketplace search results | Capture a search (for example `python`) with several result cards visible, including the rating, install count, version, and **Install** buttons. |
| `screenshots/extensions/recommended-python.png` | `extensions/recommended-extensions.md` | Editor with a Python file, Problems panel showing BasedPyright diagnostics, and status bar language mode set to Python | Capture a Python file with an intentional type error so the Problems panel and inline squiggles are visible. |
| `screenshots/browser/browser-local-folder.png` | `getting-started/browser-mode.md` | Browser → Chrome/Edge at localhost:1420 → Open Folder picks a real folder | Capture the browser window with a local folder open in Explorer, a file being edited, and the status bar showing a local browser workspace. |
| `screenshots/browser/browser-open-folder.png` | `getting-started/browser-mode.md` | Browser → Explorer → Open Folder action and folder picker | Capture the Open Folder button in the Explorer toolbar and the browser directory picker (or the OPFS fallback notice if applicable). |
| `screenshots/browser/remote-dialog-browser.png` | `getting-started/browser-mode.md` | Browser → Explorer plug icon or status bar Offline → Remote server dialog | Capture the remote dialog with Server URL, Access token, Connect button, and Server folder path. |
| `screenshots/getting-started/first-project-open-folder.png` | `getting-started/first-project.md` | Explorer → Open Folder → project folder | Capture the Explorer with the new project folder open and an empty editor area. |
| `screenshots/getting-started/first-project-git-commit.png` | `getting-started/first-project.md` | Source Control view with staged files and a typed commit message | Capture the Source Control sidebar after staging files, with the commit message box filled and the Commit button enabled. |
| `screenshots/getting-started/desktop-window.png` | `getting-started/installation.md` | Desktop app → first launch with the welcome window | Capture the MRCode desktop window right after `npm run tauri:dev` starts, showing the empty workspace, Activity Bar, and title bar. |
| `screenshots/getting-started/browser-mode-window.png` | `getting-started/installation.md` | Browser → http://localhost:1420 → editor shell | Capture the browser tab at localhost:1420 showing the editor shell without Tauri window controls. |
| `screenshots/getting-started/migrating-import-vscode.png` | `getting-started/migrating-from-vscode.md` | Extensions view → Installed tab → Import from VS Code panel | Capture the import panel listing VS Code extensions with checkboxes. |
| `screenshots/getting-started/quick-start-desktop.png` | `getting-started/quick-start.md` | Desktop → Open Folder → workspace loaded | Capture the Explorer with a freshly opened folder and the editor area ready. |
| `screenshots/getting-started/quick-start-browser.png` | `getting-started/quick-start.md` | Browser → Open Folder → local folder in Explorer | Capture the browser editor with a local folder opened through the File System Access picker. |
| `screenshots/getting-started/quick-start-remote.png` | `getting-started/quick-start.md` | Remote server dialog connected and a remote terminal running | Capture the Remote server dialog with a connected server and the Terminal panel open on a remote workspace. |
| `screenshots/remote/remote-dialog-desktop.png` | `getting-started/remote-server.md` | Explorer → plug icon (or status bar Remote/SSH) → Remote server dialog in desktop app | Capture the dialog with the Direct URL and SSH tunnel modes visible (SSH fields: host, user, port, identity file, remote port, token, start command) and the Remote Workspace section. |
| `screenshots/remote/remote-connected.png` | `getting-started/remote-server.md` | Status bar connected to a remote server and Explorer showing a remote folder | Capture the status bar remote indicator showing the connected server URL/workspace and the Explorer with the remote workspace root. |
| `screenshots/remote/terminal-remote.png` | `getting-started/remote-server.md` | Remote workspace → Terminal panel with a running remote PTY terminal | Capture an integrated terminal running a command on the remote host, with the remote indicator in the status bar. |
| `screenshots/guides/remote-ssh-tunnel.png` | `guides/remote-ssh.md` | Remote server dialog → SSH tunnel mode with host/user/port fields filled | Capture the Remote server dialog in SSH tunnel mode showing the filled fields and connected status. |
| `screenshots/guides/remote-ssh-workspace.png` | `guides/remote-ssh.md` | Remote workspace → Explorer remote folder + terminal + Git changes | Capture a remote workspace with remote Explorer, running terminal, and Source Control changes visible. |
| `screenshots/home/hero-editor.png` | `index.md` | Landing hero: full MRCode desktop window with a project open | Capture the full window at 1440×900 or larger: Activity Bar, Explorer, an open file with syntax highlighting, the Agent sidebar, and the status bar. Use the default dark theme. |
| `screenshots/user-guide/debug-view.png` | `user-guide/debugging.md` | Activity Bar → Run and Debug → launch configuration selected and a paused session | Capture the Run and Debug sidebar with Variables, Watch, Call Stack, Breakpoints, and the debug toolbar at the top of the editor. |
| `screenshots/user-guide/debug-breakpoint.png` | `user-guide/debugging.md` | Editor gutter → breakpoint dot and paused execution line highlight | Capture the editor with a red breakpoint dot in the gutter and the current paused line highlighted. |
| `screenshots/user-guide/editor-intellisense.png` | `user-guide/editor-features.md` | Editor → typing a symbol → IntelliSense suggestion widget | Capture the autocomplete dropdown with documentation and a highlighted suggestion. |
| `screenshots/user-guide/editor-find-replace.png` | `user-guide/editor-features.md` | Editor → Ctrl+F / Ctrl+H → find widget with match highlights | Capture the in-editor find widget with case/regex toggles and highlighted matches. |
| `screenshots/user-guide/git-source-control.png` | `user-guide/git-integration.md` | Activity Bar → Source Control → modified files list and commit box | Capture the Source Control sidebar with staged and unstaged sections, branch indicator, and commit message input. |
| `screenshots/user-guide/git-diff-view.png` | `user-guide/git-integration.md` | Source Control → click a changed file → side-by-side diff view | Capture the diff viewer showing HEAD vs working-tree changes with green/red highlights. |
| `screenshots/user-guide/terminal-overview.png` | `user-guide/integrated-terminal.md` | Panel → Terminal tab with an active shell prompt | Capture the Terminal panel with one tab, a shell prompt, and the panel tab bar visible. |
| `screenshots/user-guide/terminal-multiple-tabs.png` | `user-guide/integrated-terminal.md` | Panel → Terminal → two or more terminal tabs | Capture multiple terminal tabs with different shells/directories and the split terminal control if applicable. |
| `screenshots/user-guide/keyboard-shortcuts-editor.png` | `user-guide/keyboard-shortcuts.md` | Keyboard Shortcuts editor open with search results | Capture the keyboard shortcuts table showing Command, Keybinding, When, and Source columns. |
| `screenshots/ui/layout-presets.png` | `user-guide/layouts.md` | Title bar → layout preset buttons and a three-column layout | Capture the title bar preset buttons and the editor area with three columns (each with an open file), plus the drag handles between columns. |
| `screenshots/ui/customize-layout-menu.png` | `user-guide/layouts.md` | Title bar → Customize Layout popover | Capture the full **Customize Layout** popover with all sections visible: Visibility, Panel Position, Panel Alignment, Primary Side Bar Position, Activity Bar Position, Activity Bar Size, Layout Density, and Layout Modes. |
| `screenshots/ui/multi-column-drag.png` | `user-guide/layouts.md` | Dragging a tab to create a new column | Capture the moment a tab is dragged to the editor edge, showing the drop target highlight. |
| `screenshots/user-guide/multi-root-workspace.png` | `user-guide/multi-root-workspaces.md` | Explorer → Add Folder to Workspace → two roots listed | Capture the Explorer with two workspace root folders expanded. |
| `screenshots/user-guide/navigation-command-palette.png` | `user-guide/navigation.md` | Ctrl+Shift+P → Command Palette overlay | Capture the palette with a query typed and matching commands with keybindings. |
| `screenshots/user-guide/navigation-quick-open.png` | `user-guide/navigation.md` | Ctrl+P → Quick Open overlay | Capture Quick Open with a file search query and file results. |
| `screenshots/user-guide/search-find-in-files.png` | `user-guide/search.md` | Activity Bar → Search → query typed and results expanded | Capture the Search sidebar with a query, include/exclude toggle, and grouped file results showing matching lines. |
| `screenshots/user-guide/settings-ui.png` | `user-guide/settings-and-configuration.md` | Settings modal opened with the search box and categories visible | Capture the Settings UI with a search query typed and a few settings with controls visible. |
| `screenshots/user-guide/settings-json.png` | `user-guide/settings-and-configuration.md` | Settings → Open settings.json in the editor | Capture the JSON settings file open in the editor with syntax highlighting. |
| `screenshots/user-guide/themes-picker.png` | `user-guide/themes-and-appearance.md` | Command Palette → theme picker showing built-in and extension themes | Capture the theme selection list (MRCode Dark/Light, High Contrast, extension themes) with preview. |
| `screenshots/user-guide/themes-font-settings.png` | `user-guide/themes-and-appearance.md` | Settings → font family / font size / line height controls | Capture the font settings section with custom font family and size values. |
| `screenshots/ui/window-overview.png` | `user-guide/ui-tour.md` | Full application window with callouts | Capture the full MRCode desktop window with a folder open, a file in the editor, the Agent sidebar visible, and the Terminal panel open. Add numbered callouts for: Title bar, Activity Bar, Sidebar, Editor area, Panel area, Status bar. |
| `screenshots/ui/titlebar-layout-presets.png` | `user-guide/ui-tour.md` | Title bar → layout preset buttons and the Customize Layout menu open | Capture the title bar with the single/two/three column preset buttons and the **Customize Layout** popover showing Visibility, Panel Position, and Primary Side Bar Position sections. |
| `screenshots/ui/activity-bar.png` | `user-guide/ui-tour.md` | Activity Bar close-up | Capture the left Activity Bar with all icons visible, including the MRCode Agent icon at the bottom, plus the tooltip of one item. |
| `screenshots/ui/sidebar-explorer.png` | `user-guide/ui-tour.md` | Explorer sidebar with a workspace open | Capture the Explorer sidebar showing the workspace root, expanded folders, files, and the toolbar actions (new file, new folder, refresh, collapse, Open Folder, Remote Server). |
| `screenshots/ui/editor-area.png` | `user-guide/ui-tour.md` | Editor area with multiple tabs and a split column | Capture the editor with 2+ tabs, one column split into two editors, and the editor toolbar visible. |
| `screenshots/ui/panel-terminal.png` | `user-guide/ui-tour.md` | Panel area with the Terminal panel active and multiple terminal tabs | Capture the bottom panel with the Terminal tab selected, two terminal tabs, a prompt running a command, and the panel tab bar (Problems, Output, Debug Console, Terminal, Git History). |
| `screenshots/ui/statusbar.png` | `user-guide/ui-tour.md` | Status bar close-up | Capture the full bottom status bar in a workspace with a git branch, some problems, a language open, and the Remote indicator visible. |
| `screenshots/ui/command-palette.png` | `user-guide/ui-tour.md` | Command Palette open with a query typed | Capture the Command Palette overlay with a search such as `format` or `agent` typed, showing matching commands and their keybindings. |
| `screenshots/ui/quick-open.png` | `user-guide/ui-tour.md` | Quick Open overlay with file results | Capture Quick Open (Ctrl+P) with a query showing matching files from the workspace. |

---

## Generating the audit script

To check whether any placeholders remain:

```bash
cd documentation/docs
grep -rn "SCREENSHOT:" --include="*.md" . | grep -v contributing/screenshots.md
```

When every placeholder has been replaced, this list can be removed and the `screenshot` admonition style kept for future placeholders.
