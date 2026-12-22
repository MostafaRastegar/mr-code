# React UI Architecture

MRCode's user interface is built with **React** and renders inside a Tauri WebView. The UI follows a component-based architecture with reactive state management through Zustand-backed stores, integrating **Monaco Editor** for code editing and **xterm.js** for the terminal.

---

## Component Hierarchy

```mermaid
graph TB
    App[AppShell.tsx]

    subgraph "Application Shell"
        AB[ActivityBar]
        SB[Sidebar]
        EA[EditorArea]
        PA[PanelArea]
        STB[StatusBar]
        RH[ResizeHandle]
    end

    subgraph "Overlay Components"
        CP[CommandPalette]
        QO[QuickOpen]
        SS[SymbolSearch]
        SM[SettingsModal]
        WPM[WindowPromptModal]
        QPM[QuickPickModal]
        IBM[InputBoxModal]
        EO[ErrorOverlay]
        TC[ToastContainer]
    end

    subgraph "Sidebar Views"
        SV1[GitView]
        SV2[SearchView]
        SV3[ExtensionView]
        SV4[ExtensionGallery]
        SV5[DebugView]
        SV6[TreeNode]
        SV7[TreeItemView]
    end

    subgraph "Panel Views"
        PV1[Terminal]
        PV2[OutputPanel]
        PV3[ProblemsPanel]
        PV4[DebugConsole]
        PV5[GitHistoryPanel]
        PV6[CallStackPanel]
        PV7[VariablesPanel]
    end

    subgraph "Editor Components"
        EC1[DiffViewer]
        EC2[DebugToolbar]
        EC3[ContextMenu]
        EC4[BranchSwitcher]
        EC5[ResourceMetrics]
    end

    App --> AB
    App --> SB
    App --> EA
    App --> PA
    App --> STB
    App --> RH
    App --> CP
    App --> WPM
    App --> QPM
    App --> IBM
    App --> EO
    App --> TC

    SB --> SV1
    SB --> SV2
    SB --> SV3
    SB --> SV4
    SB --> SV5
    SB --> SV6

    PA --> PV1
    PA --> PV2
    PA --> PV3
    PA --> PV4
    PA --> PV5

    EA --> EC1
    EA --> EC2
    EA --> EC3
```

---

## Component Inventory

MRCode's UI consists of **35+ React components** organized by function:

### Application Shell

| Component | File | Description |
|---|---|---|
| `App` | `AppShell.tsx` | Root component. Manages layout state, resize handlers, error boundaries. |
| `ActivityBar` | `ActivityBar.tsx` | Left-most icon bar for switching between sidebar views (Explorer, Search, Git, Debug, Extensions) |
| `Sidebar` | `Sidebar.tsx` | Collapsible side panel that hosts view containers (file tree, search, git, etc.) |
| `EditorArea` | `EditorArea.tsx` | Central area containing Monaco Editor instances, tabs, split views |
| `PanelArea` | `PanelArea.tsx` | Bottom panel area for terminal, output, problems, debug console |
| `StatusBar` | `StatusBar.tsx` | Bottom status bar showing git branch, language, encoding, cursor position |
| `ResizeHandle` | `ResizeHandle.tsx` | Draggable resize handles between sidebar/editor and editor/panel |

### Editor Components

| Component | File | Description |
|---|---|---|
| `DiffViewer` | `DiffViewer.tsx` | Side-by-side and inline diff view using Monaco's diff editor |
| `DebugToolbar` | `DebugToolbar.tsx` | Floating debug controls (continue, step over, step into, step out, stop) |
| `ContextMenu` | `ContextMenu.tsx` | Right-click context menu with dynamic items from MenuRegistry |
| `BranchSwitcher` | `BranchSwitcher.tsx` | Git branch switching dropdown |
| `ResourceMetrics` | `ResourceMetrics.tsx` | CPU/memory usage indicator |

### Sidebar Views

| Component | File | Description |
|---|---|---|
| `GitView` | `GitView.tsx` | Source control panel: staged/unstaged changes, commit, push/pull |
| `SearchView` | `SearchView.tsx` | File search with regex, case sensitivity, include/exclude filters |
| `ExtensionView` | `ExtensionView.tsx` | Installed extensions management |
| `ExtensionGallery` | `ExtensionGallery.tsx` | Marketplace extension browser |
| `DebugView` | `DebugView.tsx` | Debug configuration and session management |
| `TreeNode` | `TreeNode.tsx` | Generic tree node for file explorer and custom tree views |
| `TreeItemView` | `TreeItemView.tsx` | Extension-contributed tree item rendering |

### Panel Views

| Component | File | Description |
|---|---|---|
| `Terminal` | `Terminal.tsx` | xterm.js terminal emulator wrapper |
| `OutputPanel` | `OutputPanel.tsx` | Output channel display (extension logs, task output) |
| `ProblemsPanel` | `ProblemsPanel.tsx` | Diagnostics display (errors, warnings, info from LSP) |
| `DebugConsole` | `DebugConsole.tsx` | Debug REPL console |
| `GitHistoryPanel` | `GitHistoryPanel.tsx` | Git commit history log |
| `CallStackPanel` | `CallStackPanel.tsx` | Debug call stack viewer |
| `VariablesPanel` | `VariablesPanel.tsx` | Debug variables inspector |

### Modal / Overlay Components

| Component | File | Description |
|---|---|---|
| `CommandPalette` | `CommandPalette.tsx` | Ctrl+Shift+P command palette with fuzzy search |
| `QuickOpen` | `QuickOpen.tsx` | Ctrl+P quick file open with fuzzy matching |
| `SymbolSearch` | `SymbolSearch.tsx` | Ctrl+Shift+O symbol search within file |
| `SettingsModal` | `SettingsModal.tsx` | Settings editor UI |
| `WindowPromptModal` | `WindowPromptModal.tsx` | VS Code-style window.showInformationMessage dialogs |
| `QuickPickModal` | `QuickPickModal.tsx` | VS Code-style window.showQuickPick |
| `InputBoxModal` | `InputBoxModal.tsx` | VS Code-style window.showInputBox |
| `ErrorOverlay` | `ErrorOverlay.tsx` | Full-screen error overlay for unhandled exceptions |
| `ToastContainer` | `ToastContainer.tsx` | Toast notification system |

---

## State Management

MRCode uses **Zustand-backed stores** for reactive state management. Stores are organized by domain:

```mermaid
graph TB
    subgraph "Global Stores (src/lib/stores.ts)"
        ActiveFile[activeFile]
        OpenFiles[openFiles]
        FileTree[fileTree]
        GitStatus[gitStatus]
        TerminalList[terminals]
    end

    subgraph "Feature Stores (src/lib/)"
        Settings[settingsStore]
        Activity[activityStore]
        Theme[themeStore]
        Config[configurationStore]
    end

    subgraph "UI Stores (src/stores/)"
        WindowPrompt[windowPromptStore]
        QuickPick[quickPickStore]
        InputBox[inputBoxStore]
        AppError[appErrorStore]
    end

    subgraph "App Shell (src/lib/app-shell/)"
        ShellState["AppShellState<br/>{sidebarVisible, sidebarWidth,<br/>panelVisible, panelHeight}"]
        ShellCtrl[AppShellController]
    end

    ShellCtrl --> ShellState
    Settings --> Theme
```

### Store Architecture

```typescript
// src/lib/stores.ts -- Core application stores
import { writable, derived } from 'zustand/vanilla';

export const activeFile = writable<string | null>(null);
export const openFiles = writable<FileTab[]>([]);
export const fileTree = writable<TreeNode[]>([]);
export const gitStatus = writable<GitStatusInfo | null>(null);
```

```typescript
// src/lib/settings-store.ts -- Settings with persistence
import { writable } from 'zustand/vanilla';

export const settingsStore = writable({
    theme: {
        colorTheme: 'dark',
    },
    editor: {
        fontSize: 14,
        tabSize: 4,
        wordWrap: 'off',
    },
    terminal: {
        fontSize: 13,
        shell: null, // Use system default
    },
});
```

### App Shell Controller

The `AppShellController` manages layout state (sidebar width, panel height, visibility) as a coordinated state machine:

```typescript
// src/lib/app-shell/controller.ts
export interface AppShellState {
    sidebarVisible: boolean;
    sidebarWidth: number;
    panelVisible: boolean;
    panelHeight: number;
}

export function createDefaultAppShellState(): AppShellState {
    return {
        sidebarVisible: true,
        sidebarWidth: 260,
        panelVisible: true,
        panelHeight: 200,
    };
}

export function createAppShellController(options: {
    getState: () => AppShellState;
    setState: (state: AppShellState) => void;
}) {
    return {
        initialize() { /* Load persisted layout state */ },
        destroy() { /* Persist layout state */ },
        resizeSidebar(delta: number) {
            const state = options.getState();
            options.setState({
                ...state,
                sidebarWidth: Math.max(180, Math.min(600, state.sidebarWidth + delta)),
            });
        },
        resizePanel(delta: number) {
            const state = options.getState();
            options.setState({
                ...state,
                panelHeight: Math.max(100, Math.min(500, state.panelHeight - delta)),
            });
        },
    };
}
```

---

## Monaco Editor Integration

Monaco Editor is the core code editing component, providing the same editing experience as VS Code.

### Integration Architecture

```mermaid
graph TB
    subgraph "Monaco Editor"
        Model[Text Models]
        View[Editor View]
        Languages[Language Services]
    end

    subgraph "MRCode Integration Layer"
        Registrar[MonacoRegistrar]
        NavReg[NavigationRegistrar]
        EditReg[EditingRegistrar]
        FmtReg[FormattingRegistrar]
        SymReg[SymbolRegistrar]
        ProvClient[ProviderClient]
        Transport[Language Feature Transport]
    end

    subgraph "Rust Backend"
        LFOps[language_features_ops]
        LFReg[LanguageFeaturesRegistry]
    end

    View --> Model
    Languages --> Registrar
    Registrar --> NavReg
    Registrar --> EditReg
    Registrar --> FmtReg
    Registrar --> SymReg
    NavReg --> ProvClient
    EditReg --> ProvClient
    FmtReg --> ProvClient
    SymReg --> ProvClient
    ProvClient --> Transport
    Transport -->|"Tauri IPC"| LFOps
    LFOps --> LFReg
```

### Language Feature Registration

The `src/lib/language-features/` directory provides a structured bridge between Monaco and the Rust backend:

| Directory | Purpose |
|---|---|
| `registrars/` | Register Monaco language providers (one per category) |
| `provider-clients/` | Handle IPC communication for each provider type |
| `registration-services/` | Coordinate registration lifecycle |
| `monaco-conversions.ts` | Convert between Monaco types and LSP types |
| `transport.ts` | Tauri IPC transport layer |
| `types.ts` | Shared type definitions |
| `diagnostics.ts` | Diagnostic (error/warning) management |

```typescript
// src/lib/language-features/transport.ts
import { invoke } from '@tauri-apps/api/core';

export async function requestHover(
    uri: string,
    line: number,
    character: number
): Promise<HoverResult | null> {
    return invoke('invoke_hover_provider', { uri, line, character });
}
```

---

## xterm.js Terminal Integration

The terminal uses **xterm.js** in the frontend with **portable-pty** in the Rust backend:

```mermaid
sequenceDiagram
    participant User as User
    participant XTerm as xterm.js (Frontend)
    participant Tauri as Tauri IPC
    participant TM as TerminalManager (Rust)
    participant PTY as portable-pty

    User->>XTerm: Click "New Terminal"
    XTerm->>Tauri: invoke("create_terminal", {name, shell, cwd})
    Tauri->>TM: create_terminal()
    TM->>PTY: openpty() + spawn_command()
    PTY-->>TM: Terminal ID
    TM-->>Tauri: terminal_id
    Tauri-->>XTerm: terminal_id

    XTerm->>Tauri: invoke("terminal_ready", {id})
    Tauri->>TM: start_reading(id)
    TM->>TM: Send start signal to reader thread

    loop Terminal I/O
        PTY->>TM: Reader thread: read(buf)
        TM->>Tauri: app.emit("terminal-data:{id}", data)
        Tauri->>XTerm: Event: terminal output
        XTerm->>XTerm: terminal.write(data)

        User->>XTerm: Type keystrokes
        XTerm->>Tauri: invoke("write_to_terminal", {id, data})
        Tauri->>TM: write_to_terminal()
        TM->>PTY: writer.write_all(data)
    end

    User->>XTerm: Close terminal
    XTerm->>Tauri: invoke("close_terminal", {id})
    Tauri->>TM: close_terminal()
    TM->>TM: Signal shutdown, drop master PTY
    TM->>TM: Join reader thread
```

### Terminal Features

- **Multiple terminals:** Each terminal gets a unique ID and independent PTY
- **Shell selection:** Configurable shell (bash, zsh, PowerShell, etc.)
- **Working directory:** Set per-terminal working directory
- **Resize support:** Dynamic terminal resizing with PTY resize propagation
- **Terminal profiles:** Pre-configured shell environments with custom env vars
- **Shutdown signal:** Clean shutdown via `AtomicBool` flag and reader thread join

---

## Theme System

Themes are applied with CSS custom properties. `AppShell` reads the active theme from `settingsStore` and sets `className="app theme-{theme}"`; startup code in `src/app/layout.tsx` applies basic theme colors before render to avoid flashing.

```tsx
'use client';

import { useStoreSelector } from '../lib/hooks';
import { settingsStore } from '../lib/settings-store';

export default function AppRoot({ children }: { children: React.ReactNode }) {
  const theme = useStoreSelector(settingsStore, (state) => state.theme.colorTheme);
  return <main className={`app theme-${theme}`}>{children}</main>;
}
```

```css
.theme-dark {
  --bg-primary: #1e1e1e;
  --bg-sidebar: #252526;
  --bg-editor: #1e1e1e;
  --text-primary: #cccccc;
  --accent-color: #007acc;
}

.theme-light {
  --bg-primary: #ffffff;
  --bg-sidebar: #f3f3f3;
  --bg-editor: #ffffff;
  --text-primary: #333333;
  --accent-color: #007acc;
}
```

Extension-contributed themes are managed by the Rust `ThemeRegistry` on desktop and applied through theme API calls/events. Browser mode uses the built-in theme state.

---

## Reactive Updates via Events

The frontend uses the runtime-aware `listen()` wrapper from `src/lib/tauri.ts`. In desktop mode it subscribes to Tauri events; in browser mode it subscribes to local events and `mrcode-server` SSE events.

```typescript
import { listen } from '../lib/tauri';

const unlisten = await listen<{ path: string }>('file-changed', (event) => {
  console.log('changed', event.payload.path);
});

const unlistenTerminal = await listen<{ data: string }>('terminal-data:terminal-1', (event) => {
  console.log(event.payload.data);
});
```

---

## Component Communication Patterns

### Pattern 1: Store-based state

Components share Zustand-backed stores and subscribe through hooks:

```tsx
import { useStoreValue } from '../lib/hooks';
import { activeActivity } from '../lib/activity-store';

export function ActivityLabel() {
  const activity = useStoreValue(activeActivity);
  return <span>{activity}</span>;
}
```

### Pattern 2: Event dispatching between components

Window-level custom events are defined in `src/lib/contracts/events.ts`:

```typescript
import { dispatchWindowEvent, WindowEventName } from '../lib/contracts/events';

dispatchWindowEvent(WindowEventName.refreshWorkspace);
```

Components subscribe with `window.addEventListener(WindowEventName.refreshWorkspace, handler)` and clean up in `useEffect` cleanup.

### Pattern 3: Command invocation from UI to backend

Use `executeCommand` for built-in/UI commands and `invoke` from `src/lib/tauri.ts` for backend commands:

```tsx
import { executeCommand } from '../lib/command-dispatcher';
import { invoke } from '../lib/tauri';

async function commitChanges(repoPath: string, message: string) {
  await invoke('git_commit', { repoPath, message });
  const status = await invoke('git_status', { repoPath });
  return status;
}

function handleRefresh() {
  void executeCommand('explorer.refresh');
}
```

### Pattern 4: Event subscription in components

Use `useEffect` cleanup for all listeners:

```tsx
'use client';

import { useEffect, useRef } from 'react';
import { listen } from '../lib/tauri';

export function TerminalBridge({ terminalId }: { terminalId: string }) {
  const bufferRef = useRef<string[]>([]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;

    void listen<{ data: string }>(`terminal-data:${terminalId}`, (event) => {
      bufferRef.current.push(event.payload.data);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [terminalId]);

  return null;
}
```

---

## Error Handling

### Global error handling

`AppShell.tsx` listens for `error` and `unhandledrejection`, ignores known ResizeObserver noise, stores errors in `appErrorStore`, and renders `ErrorOverlay` with a reload/recovery action.

```tsx
'use client';

import { useEffect } from 'react';
import { useStoreValue } from '../lib/hooks';
import { appErrorStore, setAppError } from '../stores/appError';
import ErrorOverlay from './ErrorOverlay';

export function ErrorShell() {
  const error = useStoreValue(appErrorStore);

  useEffect(() => {
    const onError = (event: ErrorEvent) => setAppError(event.error ?? new Error(event.message));
    const onRejection = (event: PromiseRejectionEvent) => setAppError(event.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  if (!error) return null;
  return <ErrorOverlay error={error} />;
}
```

!!! note "Error recovery"
    Reloading the window reinitializes the UI. In desktop mode the Rust backend process continues running; in browser mode the page reconnects to the saved remote server configuration if present.
