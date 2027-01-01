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

![Full application window with callouts](../assets/screenshots/ui/window-overview.png)

---

## Title bar

The custom titlebar replaces the native window decoration and keeps window controls and layout actions in one place:

- **Project name** on the left (`No Project` when no folder is open)
- **New Text File** (++ctrl+n++) and **New Window** (++ctrl+shift+n++)
- **Layout presets**: single column, two columns, three columns, split editor right
- **Customize Layout** (⋯): visibility toggles, Panel Position, Panel Alignment, Primary Side Bar Position, Activity Bar Position, Activity Bar Size, Layout Density, and Layout Modes
- Window controls: minimize, maximize/restore, close

In browser mode the window controls are hidden and the titlebar remains as the application bar.

![Title bar → layout preset buttons and the Customize Layout menu open](../assets/screenshots/ui/titlebar-layout-presets.png)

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
| **mrc-board** | Task & bug board in a movable editor tab (extension, when installed) | — |

Activity Bar items can be reordered by dragging, and the location/size is configurable from **Customize Layout**. Extensions can contribute additional Activity Bar containers (the MRCode Agent icon is one).

![Activity Bar close-up](../assets/screenshots/ui/activity-bar.png)

---

## Sidebar

The sidebar shows the view for the active Activity Bar item:

- **Explorer** — workspace folders, file tree, file actions (new file/folder, rename, delete, copy/paste, duplicate, refresh, collapse all, reveal in OS file manager), **Open Folder**, and the **Remote Server** plug icon in the toolbar.
- **Search** — search box, include/exclude patterns, replace, match toggles, and grouped results.
- **Source Control** — changes list, commit message box, branch switcher, and git actions.
- **Run and Debug** — run configurations, variables, watch, call stack, breakpoints.
- **Extensions** — marketplace/installed tabs.
- **MRCode Agent** — the agent sidebar; see the [Agent sidebar guide](../agent/chat-sidebar.md).

![Explorer sidebar with a workspace open](../assets/screenshots/ui/sidebar-explorer.png)

---

## Editor area

- **Tabs** across the top, with dirty indicator, close button, and split support.
- **Monaco Editor** with syntax highlighting, IntelliSense, multi-cursor, find/replace, folding, minimap, and breadcrumbs.
- **Editor toolbar** for quick actions (format, run, etc. depending on the active file).
- **Split columns** — drag the resize handles between columns; close a column with its close button.

![Editor area with multiple tabs and a split column](../assets/screenshots/ui/editor-area.png)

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

![Panel area with the Terminal panel active and multiple terminal tabs](../assets/screenshots/ui/panel-terminal.png)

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

![Status bar close-up](../assets/screenshots/ui/statusbar.png)

---

## Narrow widths and mobile layout

At viewport widths of **820px and below**, MRCode automatically switches to a compact, touch-friendly layout:

- The **Activity Bar** moves to the bottom of the window as a horizontally scrollable navigation bar with larger touch targets.
- The **Primary Side Bar** and **Secondary Side Bar** open as slide-over drawers above the editor with a backdrop. Opening a file closes the drawer automatically, and tapping the backdrop or the active Activity Bar item closes it too.
- The **Panel** (Problems, Output, Debug Console, Terminal, Git History) docks under the editor as a bounded bottom sheet; maximize and close controls remain in the panel tab bar.
- The **Title Bar** keeps the project name, **Customize Layout**, and window controls; layout preset buttons and the new-file/new-window shortcuts collapse to leave room.
- Editor tabs and the editor toolbar scroll horizontally with larger close targets. The minimap is hidden, the breadcrumb row is compact, and split columns stack vertically so multi-column layouts remain usable.
- The **Status Bar** scrolls horizontally and drops the zoom controls on the narrowest screens.
- Dialogs adapt to the viewport: **Settings**, **Extensions**, **Diff Viewer**, **Resource Metrics**, and command/quick-open palettes become full-screen or near-full-screen sheets, Settings tabs become a horizontal strip, and inputs use touch-friendly heights. The diff viewer switches to inline view and disables the minimap on narrow widths.
- Safe-area insets are respected for bottom navigation, status bars, and full-screen sheets on notched/handheld devices.

<!-- SCREENSHOT: screenshots/ui/mobile-layout.png -->
!!! screenshot "Narrow viewport (≤820px) → Mobile layout with bottom Activity Bar and Explorer drawer open"
    Capture the editor with the bottom Activity Bar, the slide-over Explorer drawer and backdrop, and a narrow-width Settings or Extension Gallery sheet. Use a phone-sized viewport.

---

## Command Palette and Quick Open

- **Command Palette** (++ctrl+shift+p++) — run any registered command, including built-in commands and extension commands. Type to filter, ++enter++ to run.
- **Quick Open** (++ctrl+p++) — jump to files by name.
- **Symbol Search** (++ctrl+shift+o++) — jump to symbols in the active file.
- **Go to Line** (++ctrl+g++) — jump to a line/column.

![Command Palette open with a query typed](../assets/screenshots/ui/command-palette.png)

![Quick Open overlay with file results](../assets/screenshots/ui/quick-open.png)

---

## Themes

MRCode ships with dark, light, high-contrast, and high-contrast light themes, and supports CSS custom property theming plus color themes contributed by extensions. Change themes from the Command Palette or Settings; see [Themes and Appearance](themes-and-appearance.md).

---

## Next steps

- [Editor Features](editor-features.md)
- [Navigation](navigation.md)
- [Layouts and Customization](layouts.md)
- [Keyboard Shortcuts](keyboard-shortcuts.md)
