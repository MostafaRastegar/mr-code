---
title: Layouts and Customization
description: Use layout presets, split columns, drag-resizable panels, and the Customize Layout menu in MRCode.
---

# Layouts and Customization

MRCode has a multi-column, drag-resizable workbench. Everything from column presets to panel position and activity bar size is controlled from the title bar.

---

## Layout presets

The title bar has quick layout buttons:

| Button | Result |
|---|---|
| **Single column layout** | One editor column |
| **Two columns layout** | Two editor columns |
| **Three columns layout** | Three editor columns |
| **Split editor right** | Splits the active editor into a new column to the right |

![Title bar → layout preset buttons and a three-column layout](../assets/screenshots/ui/layout-presets.png)

---

## Customize Layout menu

Click **Customize Layout** (⋯ icon in the title bar) to open a popover with:

- **Visibility** — toggle sidebar, panel, secondary sidebar, status bar, and other regions
- **Panel Position** — bottom, top, left, right
- **Panel Alignment** — left, center, right
- **Primary Side Bar Position** — left or right
- **Activity Bar Position** — default (left), top, bottom, hidden
- **Activity Bar Size** — default or compact
- **Layout Density** — default or compact
- **Layout Modes** — additional workbench modes

Settings are persisted in the workbench layout store and restored on reload.

![Title bar → Customize Layout popover](../assets/screenshots/ui/customize-layout-menu.png)

---

## Multi-column editor

- Drag the vertical handles between columns to resize; double-click a handle to toggle sizes (configurable).
- Close a column from its column header.
- Each column has its own tab bar, active editor, and panel pane.
- Open a new column with **Split editor right** in the title bar or by dragging a tab to the edge of the editor area.

![Dragging a tab to create a new column](../assets/screenshots/ui/multi-column-drag.png)

---

## Panel and sidebar

- Drag the edge between the sidebar/panel and the editor to resize.
- Toggle the sidebar with ++ctrl+b++ and the panel with ++ctrl+j++.
- Change panel and sidebar positions from **Customize Layout**.
- The panel hosts Problems, Output, Debug Console, Terminal, and Git History; each panel tab can be dragged to another pane.

---

## Narrow widths and mobile layout

For narrow windows, phones, and tablets (**820px wide and below**), MRCode switches to an automatic responsive layout instead of the desktop grid: the Activity Bar becomes a bottom navigation bar, sidebars open as slide-over drawers over the editor, the panel becomes a bottom sheet, split editor columns stack vertically, and dialogs use full-screen sheets with touch-friendly targets. See [Interface Tour → Narrow widths and mobile layout](ui-tour.md#narrow-widths-and-mobile-layout) for the full behavior and screenshot placeholder.

---

## Persistence

Layout state (columns, sizes, visibility, positions, activity bar order) is stored per workspace/user in the workbench stores and restored when you reopen MRCode. Some workbench settings also live in `settings.json` under `workbench.*` and `window.*` — see [Configuration Options](../reference/configuration-options.md).

---

## Next steps

- [Interface Tour](ui-tour.md)
- [Settings and Configuration](settings-and-configuration.md)
- [Themes and Appearance](themes-and-appearance.md)
