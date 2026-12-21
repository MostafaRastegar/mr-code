---
title: CLI Reference
description: Complete reference for the MRCode command-line interface -- all flags, subcommands, and environment variables.
---

# CLI Reference

MRCode provides a full-featured CLI for opening files, managing extensions, and controlling editor behavior from the terminal. After installation, the `mrcode` binary is available on your `PATH`.

---

## Synopsis

```
mrcode [options] [path...]
```

When invoked without arguments, MRCode opens the most recent workspace. When given one or more paths, it opens each file or folder in an editor window.

---

## Commands

### Opening Files and Folders

| Command | Description |
|---|---|
| `mrcode` | Open MRCode (restores the last session) |
| `mrcode <file>` | Open a specific file in the editor |
| `mrcode <folder>` | Open a folder as the workspace root |
| `mrcode <file1> <file2> ...` | Open multiple files in tabs |
| `mrcode <folder1> <folder2> ...` | Open a multi-root workspace |

```bash
# Open the current directory
mrcode .

# Open a specific file
mrcode src/main.rs

# Open multiple files
mrcode index.html style.css app.js

# Open a multi-root workspace
mrcode ~/projects/frontend ~/projects/backend
```

---

### Window Behavior

| Flag | Short | Description |
|---|---|---|
| `--new-window` | `-n` | Force a new window instead of reusing an existing one |
| `--reuse-window` | `-r` | Reuse the most recently active window |
| `--wait` | `-w` | Wait for the file to be closed before returning (useful for `$EDITOR`) |
| `--locale <locale>` | | Set the display language (e.g., `en`, `de`, `ja`) |

```bash
# Always open in a new window
mrcode --new-window ~/projects/my-app

# Reuse the existing window
mrcode --reuse-window README.md

# Use MRCode as your git commit editor
git config --global core.editor "mrcode --wait"
```

---

### File Navigation

| Flag | Description |
|---|---|
| `--goto <file>:<line>:<column>` | Open a file and place the cursor at the specified line and column |
| `--diff <file1> <file2>` | Open the diff editor comparing two files side by side |

```bash
# Open a file at line 42, column 10
mrcode --goto src/main.rs:42:10

# Compare two files
mrcode --diff old_config.json new_config.json
```

!!! tip "Shorthand goto syntax"
    You can also use the colon syntax directly without the `--goto` flag:

    ```bash
    mrcode src/main.rs:42:10
    ```

    MRCode detects the `file:line:col` pattern automatically when a file path is given.

---

### Extension Management

| Flag | Description |
|---|---|
| `--install-extension <id-or-path>` | Install an extension by marketplace ID or `.vsix` file path |
| `--uninstall-extension <id>` | Uninstall an extension by its identifier |
| `--list-extensions` | List all installed extensions |
| `--show-versions` | Show extension versions when listing (use with `--list-extensions`) |
| `--force` | Skip confirmation prompts during install/uninstall |

```bash
# Install an extension from the marketplace
mrcode --install-extension rust-lang.rust-analyzer

# Install from a local .vsix file
mrcode --install-extension ~/downloads/my-extension-0.1.0.vsix

# Uninstall an extension
mrcode --uninstall-extension rust-lang.rust-analyzer

# List all installed extensions with versions
mrcode --list-extensions --show-versions
```

**Example output from `--list-extensions --show-versions`:**

```
esbenp.prettier-vscode@10.1.0
rust-lang.rust-analyzer@0.4.1894
dbaeumer.vscode-eslint@3.0.10
```

---

### Informational Flags

| Flag | Short | Description |
|---|---|---|
| `--version` | `-v` | Print the MRCode version and exit |
| `--help` | `-h` | Show the help message with all available flags |
| `--status` | `-s` | Print process status and diagnostics |
| `--verbose` | | Enable verbose logging to the terminal |

```bash
# Print version information
mrcode --version
# Output: MRCode 0.1.0 (Tauri 2.x, commit abc1234)

# Show detailed process status
mrcode --status
```

**Example output from `--status`:**

```
MRCode 0.1.0

Process Information:
  PID:            12345
  Uptime:         2h 15m
  Memory (RSS):   48 MB
  CPU:            0.3%

Extension Host:
  Status:         Running
  Extensions:     12 loaded
  PID:            12346
  Memory (RSS):   85 MB

Workspaces:
  /home/user/projects/my-app (active)
```

---

### Advanced Options

| Flag | Description |
|---|---|
| `--extensionDevelopmentPath <path>` | Load an extension in development mode from the given path |
| `--inspect-extensions <port>` | Attach a Node.js debugger to the extension host on the specified port |
| `--disable-extensions` | Start MRCode without loading any extensions |
| `--disable-gpu` | Disable GPU hardware acceleration |
| `--log <level>` | Set the log level: `trace`, `debug`, `info`, `warn`, `error`, `off` |
| `--user-data-dir <path>` | Override the user data directory |
| `--extensions-dir <path>` | Override the extensions installation directory |
| `--prof-startup` | Profile startup performance and write results to the console |

```bash
# Develop and test an extension
mrcode --extensionDevelopmentPath ~/projects/my-extension

# Debug the extension host
mrcode --inspect-extensions 9229

# Run without extensions (for troubleshooting)
mrcode --disable-extensions

# Use a custom data directory (useful for isolated testing)
mrcode --user-data-dir /tmp/mrcode-test
```

---

## Environment Variables

MRCode reads the following environment variables to configure behavior at startup. All variables are optional; MRCode uses sensible defaults when they are not set.

| Variable | Default | Description |
|---|---|---|
| `MRCODE_USER_DATA_DIR` | `~/.config/mrcode` (Linux), `~/Library/Application Support/mrcode` (macOS), `%APPDATA%\mrcode` (Windows) | Override the user data directory for settings, keybindings, and state |
| `MRCODE_EXTENSIONS_DIR` | `<user-data-dir>/extensions` | Override the directory where extensions are installed |
| `MRCODE_LOG_LEVEL` | `info` | Set the default log level (`trace`, `debug`, `info`, `warn`, `error`, `off`) |
| `MRCODE_DEV` | (unset) | When set to `1`, enables development mode with additional debug output |
| `MRCODE_DISABLE_GPU` | (unset) | When set to `1`, disables GPU hardware acceleration |
| `MRCODE_NNG_TIMEOUT` | `5000` | Timeout in milliseconds for NNG IPC messages to the extension host |
| `MRCODE_FORCE_COLOR` | (unset) | When set to `1`, forces colored output in the terminal even without a TTY |
| `MRCODE_LOCALE` | System locale | Override the display language (e.g., `en`, `de`, `ja`, `zh-cn`) |
| `EDITOR` | (unset) | If set to `mrcode --wait`, MRCode is used as the default editor for git and other CLI tools |
| `VISUAL` | (unset) | Same as `EDITOR`, preferred by some Unix tools |
| `HTTP_PROXY` | (unset) | HTTP proxy URL for marketplace and update requests |
| `HTTPS_PROXY` | (unset) | HTTPS proxy URL for marketplace and update requests |
| `NO_PROXY` | (unset) | Comma-separated list of hosts that bypass the proxy |
| `RUSTC_WRAPPER` | (unset) | Used during builds from source (e.g., `sccache` for faster recompilation) |

!!! tip "Setting environment variables permanently"

    === "macOS / Linux (bash/zsh)"

        Add to your shell profile (`~/.bashrc`, `~/.zshrc`, etc.):

        ```bash
        export MRCODE_LOG_LEVEL="debug"
        export MRCODE_EXTENSIONS_DIR="$HOME/.mrcode-extensions"
        ```

    === "Windows (PowerShell)"

        Set persistent environment variables:

        ```powershell
        [Environment]::SetEnvironmentVariable("MRCODE_LOG_LEVEL", "debug", "User")
        [Environment]::SetEnvironmentVariable("MRCODE_EXTENSIONS_DIR", "$env:USERPROFILE\.mrcode-extensions", "User")
        ```

---

## Exit Codes

| Code | Meaning |
|---|---|
| `0` | Success |
| `1` | General error |
| `2` | Invalid command-line argument |
| `3` | Extension install/uninstall failed |
| `4` | File or folder not found |
| `5` | Permission denied |

---

## Shell Completion

MRCode can generate shell completion scripts for tab-completion support.

=== "Bash"

    ```bash
    mrcode --generate-completion bash > ~/.local/share/bash-completion/completions/mrcode
    ```

=== "Zsh"

    ```zsh
    mrcode --generate-completion zsh > ~/.zfunc/_mrcode
    # Add to .zshrc: fpath=(~/.zfunc $fpath)
    ```

=== "Fish"

    ```fish
    mrcode --generate-completion fish > ~/.config/fish/completions/mrcode.fish
    ```

=== "PowerShell"

    ```powershell
    mrcode --generate-completion powershell >> $PROFILE
    ```

---

## Usage Examples

### Use MRCode as your default `$EDITOR`

```bash
export EDITOR="mrcode --wait"
export VISUAL="mrcode --wait"
```

This lets tools like `git commit`, `crontab -e`, and `kubectl edit` open MRCode and wait for you to close the file before continuing.

### Pipe content into MRCode

```bash
# Open stdin in a new editor tab
echo "Hello, MRCode" | mrcode -

# Pipe command output into the editor
kubectl logs my-pod | mrcode -
```

### Diff two branches of a file

```bash
mrcode --diff <(git show main:config.json) <(git show feature:config.json)
```

### Profile startup performance

```bash
mrcode --prof-startup
# Writes timing data to the console:
# [startup] Window ready: 68ms
# [startup] Extensions loaded: 142ms
# [startup] Workspace indexed: 210ms
```

---

## See Also

- [Installation](../getting-started/installation.md) -- installing MRCode and adding it to your `PATH`
- [Configuration Options](configuration-options.md) -- all `settings.json` options
- [Keyboard Shortcuts Reference](keyboard-shortcuts-reference.md) -- complete shortcut tables
