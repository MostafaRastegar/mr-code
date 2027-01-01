# Integrated Terminal

MRCode includes a fully featured integrated terminal so you can run shell commands, build scripts, and interactive programs without leaving the editor. The terminal is rendered by [xterm.js](https://xtermjs.org/) on the frontend (`Terminal.tsx`) and backed by a native pseudo-terminal (PTY) managed by the Rust `TerminalManager` through `terminal_ops` commands.

---

## Terminal Overview

![Panel → Terminal tab with an active shell prompt](../assets/screenshots/user-guide/terminal-overview.png)

The integrated terminal stack consists of two layers:

- **Frontend** -- `Terminal.tsx` wraps an xterm.js instance with fit and web-links add-ons. User keystrokes are sent through `invoke("write_to_terminal", ...)` and output arrives via `listen("terminal-data:<id>")`; the same code works in desktop mode (Tauri IPC) and browser mode (`mrcode-server` SSE).
- **Backend** -- `mrcode-terminal` (`TerminalManager`) creates and manages PTY processes using `portable-pty`. In desktop mode it runs inside Tauri; in browser mode it runs inside `mrcode-server`. Each terminal runs a real shell with full TTY semantics, including signal handling and job control. PTY output is decoded incrementally as UTF-8 so multi-byte characters split across read chunks are not corrupted.

---

## Opening the Terminal

| Action | Shortcut |
|---|---|
| Toggle terminal panel | ++ctrl+grave++ |
| Create new terminal | Click `+` in the terminal tabs |

You can also open a terminal from:

- The status bar terminal icon or Command Palette `View: Toggle Terminal`
- The **Panel Area** tab bar -- click the `+` button

!!! note "Browser mode"
    In browser mode, terminal sessions run on the connected `mrcode-server` machine. Open the Remote Server dialog and connect first. Local `/browser/...` workspaces start the remote shell in the server working directory because the server cannot access files chosen through the browser file picker.

!!! note
    The ++ctrl+grave++ shortcut uses the backtick key, also known as the grave accent key, located below ++escape++ on most keyboards.

!!! tip
    If the terminal panel is already open but focus is elsewhere (for example in the editor), pressing ++ctrl+grave++ focuses the terminal first. Pressing it again closes the panel.

---

## Multiple Terminals

![Panel → Terminal → two or more terminal tabs](../assets/screenshots/user-guide/terminal-multiple-tabs.png)

MRCode supports multiple concurrent terminal instances. Each terminal runs in its own PTY process and can use a different shell.

### Managing Terminals

- **Create a new terminal**: ++ctrl+shift+grave++ or click the `+` icon in the terminal tab bar.
- **Switch between terminals**: Click a terminal tab, or use the dropdown list in the terminal panel header.
- **Rename a terminal**: Right-click the terminal tab and select **Rename**.
- **Close a terminal**: Click the trash icon on the terminal tab, or type `exit` in the shell.

The backend `list_terminals` command returns all active terminal sessions:

```rust
pub fn list_terminals(
    terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<Vec<TerminalInfo>, String>
```

!!! tip
    Use descriptive names for your terminals (e.g., "dev server", "build", "tests") to quickly identify them when you have several open.

---

## Agent Access to Terminal Output

MRCode Agent can read the currently open terminal live. The frontend registers each xterm.js instance in the terminal registry (`src/lib/terminal-registry.ts`), and the built-in `mrcode.terminal.getContent` command returns a snapshot of the active terminal's buffer, selection, size, and open terminal list.

Use any of these entry points:

- **MRCode Agent: Add Terminal Output to Chat** from the Command Palette or the terminal context menu
- The **Reference terminal** button in the Agent composer tools row
- `/terminal` (or `/terminal <question>`) in the Agent composer
- `@terminal` in the Agent composer, which stays a compact reference in the chat
- The bundled OpenCode `read_terminal` tool, which reads the active terminal on demand and accepts `waitSeconds` (up to 30) to wait for new output

Snapshots include the most recent 200 lines by default (the tool can request up to 2000) and clearly mark when output was truncated. If text is selected in the terminal, it is included separately. Terminal text is read on demand by the tool and is not pasted into the user's chat message. Reading terminal output works in both MRCode (from the xterm.js buffer) and Visual Studio Code (from the active terminal buffer).

---

## Split Terminals

You can split a terminal horizontally to view two terminals side by side within the same panel.

- **Split terminal**: Click the split icon in the terminal panel header, or use the Command Palette and type `Terminal: Split Terminal`.
- **Navigate between split panes**: ++alt+left++ and ++alt+right++.
- **Resize panes**: Drag the divider between the split terminals.

---

## Terminal Profiles

Terminal profiles define which shell to use and how to launch it. MRCode auto-detects available shells on your system.

### Default Profiles

=== "macOS"

    - `/bin/zsh` (default)
    - `/bin/bash`
    - `/bin/sh`

=== "Linux"

    - `/bin/bash` (default)
    - `/bin/zsh`
    - `/bin/sh`

=== "Windows"

    - `PowerShell` (default)
    - `Command Prompt` (cmd.exe)
    - `Git Bash` (if installed)
    - `WSL` (if installed)

### Configuring Profiles

You can configure terminal profiles in your settings:

```json
{
  "terminal.integrated.profiles.linux": {
    "bash": {
      "path": "/bin/bash",
      "args": ["-l"]
    },
    "zsh": {
      "path": "/bin/zsh"
    },
    "fish": {
      "path": "/usr/bin/fish"
    }
  },
  "terminal.integrated.defaultProfile.linux": "zsh"
}
```

---

## Shell Selection

When creating a new terminal, you can choose which shell to use:

1. Open the Command Palette with ++ctrl+shift+p++.
2. Type `Terminal: Select Default Profile`.
3. Choose from the list of detected shells.

Alternatively, use the dropdown arrow next to the `+` button in the terminal panel to create a terminal with a specific shell without changing the default.

The Rust backend accepts a shell parameter when creating terminals:

```rust
pub fn create_terminal(
    name: Option<String>,
    shell: Option<String>,
    cwd: Option<String>,
    app_handle: AppHandle,
    terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<String, String>
```

---

## Copy and Paste

Terminal copy and paste uses platform-standard shortcuts:

| Action | macOS | Linux / Windows |
|---|---|---|
| Copy | ++cmd+c++ | ++ctrl+shift+c++ |
| Paste | ++cmd+v++ | ++ctrl+shift+v++ |

!!! note
    On Linux and Windows, the terminal uses ++ctrl+shift+c++ and ++ctrl+shift+v++ (rather than ++ctrl+c++ and ++ctrl+v++) because ++ctrl+c++ sends the `SIGINT` signal to the running process.

Text selection in the terminal works as follows:

- **Select text**: Click and drag, or double-click to select a word.
- **Select a line**: Triple-click.
- **Select all**: No default shortcut; use the right-click context menu.

---

## Terminal Customization

### Font and Appearance

Configure the terminal's visual appearance in settings:

```json
{
  "terminal.integrated.fontFamily": "JetBrains Mono",
  "terminal.integrated.fontSize": 14,
  "terminal.integrated.lineHeight": 1.2,
  "terminal.integrated.cursorStyle": "block",
  "terminal.integrated.cursorBlinking": true
}
```

### Cursor Styles

Available cursor styles:

- `"block"` -- solid rectangle (default)
- `"underline"` -- horizontal line below the character
- `"bar"` -- vertical line to the left of the character

### Scrollback

Control how many lines the terminal keeps in its scroll buffer:

```json
{
  "terminal.integrated.scrollback": 10000
}
```

### Terminal Colors

Terminal colors follow your active color theme. You can override individual ANSI colors in your theme or settings:

```json
{
  "workbench.colorCustomizations": {
    "terminal.background": "#1e1e2e",
    "terminal.foreground": "#cdd6f4",
    "terminalCursor.foreground": "#f5e0dc"
  }
}
```

---

## Working Directory

By default, new terminals open with the working directory set to your workspace root. You can customize this behavior:

```json
{
  "terminal.integrated.cwd": "/path/to/custom/directory"
}
```

### Per-Terminal Working Directory

When creating a terminal programmatically (or via the `create_terminal` Tauri command), you can specify a custom working directory through the `cwd` parameter.

!!! tip
    Right-click a folder in the Explorer and select **Open in Integrated Terminal** to launch a terminal pre-set to that folder's path.

---

## Terminal Resize

The terminal automatically resizes to fit the panel dimensions. The initial fitted size is sent to the PTY before the shell reader starts, and every later panel or window resize notifies the backend via the `resize_terminal` command:

```rust
pub fn resize_terminal(
    terminal_id: String,
    cols: u16,
    rows: u16,
    terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<(), String>
```

The xterm.js `fit` add-on calculates the correct number of columns and rows based on the current panel size and font metrics.

---

## Terminal Shortcuts Reference

| Action | Shortcut |
|---|---|
| Toggle terminal | ++ctrl+grave++ |
| New terminal | ++ctrl+shift+grave++ |
| Copy (Linux/Windows) | ++ctrl+shift+c++ |
| Paste (Linux/Windows) | ++ctrl+shift+v++ |
| Copy (macOS) | ++cmd+c++ |
| Paste (macOS) | ++cmd+v++ |
| Clear terminal | ++ctrl+k++ (in terminal) |
| Kill terminal | Click the trash icon |
| Switch terminal | Terminal dropdown |
| Split terminal | Command Palette or split icon |
| Navigate split panes | ++alt+left++ / ++alt+right++ |

!!! warning
    If the terminal does not respond to input, the shell process may have crashed. Check the terminal tab for an error indicator and create a new terminal if needed. You can also check the MRCode developer console (++ctrl+shift+i++) for error details.
