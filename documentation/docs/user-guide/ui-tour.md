---
title: Interface Tour
description: A guided tour of the MRCode window — title bar, Activity Bar, sidebar, editor, panels, status bar, and the Agent sidebar.
---

# Interface Tour

MRCode follows the familiar VS Code layout, with a custom titlebar and multi-column workbench. This page walks through each region of the window so you know where every feature lives.

---

## The window at a glance

```text
┌──────────────────────────────────────────────────────────────────┐
│ Title bar: project · new file/window · layout presets · ⋯ · window controls │
├──┬─────────────────┬─────────────────────────────────────────────┤
│A │ Activity Bar    │ Editor area (tabs + Monaco editor, split columns) │
│c │                 │                                             │
│t │ Sidebar         │                                             │
│i │ (Explorer,      ├─────────────────────────────────────────────┤
│v │ Search, SCM,    │ Panel area: Problems · Output · Debug Console · Terminal · Git History │
│i │ Run, Extensions,│                                             │
│t │ Agent)          │                                             │
│y │                 │                                             │
├──┴─────────────────┴─────────────────────────────────────────────┤
│ Status bar: Remote/SSH · branch · problems · cursor · language · zoom │
└──────────────────────────────────────────────────────────────────┘
```

<!-- SCREENSHOT: screenshots/ui/window-overview.png -->
!!! screenshot "Full application window with callouts"
    Capture the full MRCode desktop window with a folder open, a file in the editor, the Agent sidebar visible, and the Terminal panel open. Add numbered callouts for: Title bar, Activity Bar, Sidebar, Editor area, Panel area, Status bar.

---

## Title bar

The custom titlebar replaces the native window decoration and keeps window controls and layout actions in one place:

- **Project name** on the left (`No Project` when no folder is open)
- **New Text File** (++ctrl+n++) and **New Window** (++ctrl+shift+n++)
- **Layout presets**: single column, two columns, three columns, split editor right
- **Customize Layout** (⋯): visibility toggles, Panel Position, Panel Alignment, Primary Side Bar Position, Activity Bar Position, Activity Bar Size, Layout Density, and Layout Modes
- Window controls: minimize, maximize/restore, close

In browser mode the window controls are hidden and the titlebar remains as the application bar.

<!-- SCREENSHOT: screenshots/ui/titlebar-layout-presets.png -->
!!! screenshot "Title bar → layout preset buttons and the Customize Layout menu open"
    Capture the title bar with the single/two/three column preset buttons and the **Customize Layout** popover showing Visibility, Panel Position, and Primary Side Bar Position sections.

See [Layouts and Customization](layouts.md) for details.

---

## Activity Bar

The vertical strip on the left switches the sidebar view. Built-in items, top to bottom:

| Icon / title | Opens | Default shortcut |
|---|---|---|
| **Explorer** | File tree, open editors, workspace folders | ++ctrl+shift+e++ |
| **Search** | Search and replace across files | ++ctrl+shift+f++ |
| **Source Control** | Git changes, branches, commit message | ++ctrl+shift+g++ |
| **Run and Debug** | Run configurations, variables, call stack, breakpoints | — |
| **Extensions** | Marketplace and installed extensions | ++ctrl+shift+x++ |
| **MRCode Agent** | Agent sidebar (extension, when installed) | — |

Activity Bar items can be reordered by dragging, and the location/size is configurable from **Customize Layout**. Extensions can contribute additional Activity Bar containers (the MRCode Agent icon is one).

<!-- SCREENSHOT: screenshots/ui/activity-bar.png -->
!!! screenshot "Activity Bar close-up"
    Capture the left Activity Bar with all icons visible, including the MRCode Agent icon at the bottom, plus the tooltip of one item.

---

## Sidebar

The sidebar shows the view for the active Activity Bar item:

- **Explorer** — workspace folders, file tree, file actions (new file/folder, rename, delete, copy/paste, duplicate, refresh, collapse all), **Open Folder**, and the **Remote Server** plug icon in the toolbar.
- **Search** — search box, include/exclude patterns, replace, match toggles, and grouped results.
- **Source Control** — changes list, commit message box, branch switcher, and git actions.
- **Run and Debug** — run configurations, variables, watch, call stack, breakpoints.
- **Extensions** — marketplace/installed tabs.
- **MRCode Agent** — the agent sidebar; see the [Agent sidebar guide](../agent/chat-sidebar.md).

<!-- SCREENSHOT: screenshots/ui/sidebar-explorer.png -->
!!! screenshot "Explorer sidebar with a workspace open"
    Capture the Explorer sidebar showing the workspace root, expanded folders, files, and the toolbar actions (new file, new folder, refresh, collapse, Open Folder, Remote Server).

---

## Editor area

- **Tabs** across the top, with dirty indicator, close button, and split support.
- **Monaco Editor** with syntax highlighting, IntelliSense, multi-cursor, find/replace, folding, minimap, and breadcrumbs.
- **Editor toolbar** for quick actions (format, run, etc. depending on the active file).
- **Split columns** — drag the resize handles between columns; close a column with its close button.

<!-- SCREENSHOT: screenshots/ui/editor-area.png -->
!!! screenshot "Editor area with multiple tabs and a split column"
    Capture the editor with 2+ tabs, one column split into two editors, and the editor toolbar visible.

---

## Panel area

The dockable panel at the bottom hosts:

| Panel | Content |
|---|---|
| **Problems** | Diagnostics from language servers/extensions; click to jump to the location |
| **Output** | Output channels, including extension and language server output |
| **Debug Console** | Debug session console and evaluation results |
| **Terminal** | xterm.js terminals with multiple PTY tabs |
| **Git History** | Commit history from the Git History extension |

Toggle the panel with ++ctrl+j++; focus the terminal with ++ctrl+`++ (or the status bar terminal button). Drag the panel handle to resize, and use **Customize Layout** to move the panel.

<!-- SCREENSHOT: screenshots/ui/panel-terminal.png -->
!!! screenshot "Panel area with the Terminal panel active and multiple terminal tabs"
    Capture the bottom panel with the Terminal tab selected, two terminal tabs, a prompt running a command, and the panel tab bar (Problems, Output, Debug Console, Terminal, Git History).

---

## Status bar

The status bar along the bottom contains, from left to right:

- **Remote/SSH** indicator — click to open the Remote server dialog; shows **Offline** when disconnected and highlights when connected
- Extension-contributed status items
- **Branch switcher** — click to switch branches
- **Problems** counter — click to toggle the Problems panel
- **Terminal** toggle (++ctrl+`++)
- Extension-contributed items on the right
- **Zoom controls** (`-`, percentage/reset, `+`)
- **Go to Line/Column**
- **Encoding** and **Language Mode** selectors
- **Feedback** button

<!-- SCREENSHOT: screenshots/ui/statusbar.png -->
!!! screenshot "Status bar close-up"
    Capture the full bottom status bar in a workspace with a git branch, some problems, a language open, and the Remote indicator visible.

---

## Command Palette and Quick Open

- **Command Palette** (++ctrl+shift+p++) — run any registered command, including built-in commands and extension commands. Type to filter, ++enter++ to run.
- **Quick Open** (++ctrl+p++) — jump to files by name.
- **Symbol Search** (++ctrl+shift+o++) — jump to symbols in the active file.
- **Go to Line** (++ctrl+g++) — jump to a line/column.

<!-- SCREENSHOT: screenshots/ui/command-palette.png -->
!!! screenshot "Command Palette open with a query typed"
    Capture the Command Palette overlay with a search such as `format` or `agent` typed, showing matching commands and their keybindings.

<!-- SCREENSHOT: screenshots/ui/quick-open.png -->
!!! screenshot "Quick Open overlay with file results"
    Capture Quick Open (Ctrl+P) with a query showing matching files from the workspace.

---

## Themes

MRCode ships with dark, light, high-contrast, and high-contrast light themes, and supports CSS custom property theming plus color themes contributed by extensions. Change themes from the Command Palette or Settings; see [Themes and Appearance](themes-and-appearance.md).

---

## Next steps

- [Editor Features](editor-features.md)
- [Navigation](navigation.md)
- [Layouts and Customization](layouts.md)
- [Keyboard Shortcuts](keyboard-shortcuts.md)
