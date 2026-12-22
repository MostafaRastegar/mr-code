# MRCode Frontend (`src/`)

This directory contains the Next.js 16 / React 19 frontend for MRCode. It is statically exported (`output: 'export'`) and works in two runtime modes:

- **Desktop:** hosted inside Tauri, communicating via Tauri IPC
- **Browser:** served as a static site, using the browser backend and optional `mrcode-server`

## Architecture

```
src/
├── app/              # Next.js App Router (layout.tsx, page.tsx, globals, fonts)
├── components/       # React components + co-located CSS (AppShell.tsx root)
├── stores/           # Zustand-backed global stores
├── lib/
│   ├── tauri.ts      # Runtime switch: Tauri IPC or browser backend
│   ├── browser/      # Browser FS, remote client, built-ins, local event bus
│   ├── agent/        # Agent API/controller/streaming helpers
│   ├── contracts/    # Command contracts and event names
│   ├── app-shell/    # Shell state controller
│   └── ...           # Command dispatcher, keybindings, settings, Monaco helpers
├── app.css           # Global CSS custom properties and layout styles
```

### Runtime IPC selection

`src/lib/tauri.ts` exports the same `invoke`, `listen`, `getCurrentWindow`, `open`, and `saveFileDialog` API used across the frontend:

- In Tauri (`isTauriRuntime()` is true): re-exports Tauri invoke/listen/dialog/window APIs.
- In a browser: routes to `src/lib/browser/backend.ts` and `src/lib/browser/events.ts`.

Browser routing rules:

- `/browser/...` paths are handled locally by `src/lib/browser/fs.ts` (File System Access API, OPFS, IndexedDB).
- Git, terminal, Agent, and remote workspace commands are sent to `mrcode-server` via `src/lib/browser/remote.ts` using `POST /rpc` + `GET /events`.
- Local UI/session commands (`get_session_state`, command/keybinding registries, workspace folder persistence, etc.) are implemented in `src/lib/browser/backend.ts`.

### State management

Global state uses Zustand-backed stores in `src/stores/`, with React hooks in `src/lib/hooks.ts`:

| Store / module | Purpose |
|---|---|
| `editorStore` | Open documents, active editor, tabs, cursor positions |
| `workspaceStore` | File tree, workspace root, selected file, lazy directory state |
| `settingsStore` | Theme, editor/terminal settings, agent settings |
| `agentStore` | Agent status, sessions, messages, permissions, catalogs |
| `sessionState` | Session state, workspace folders, recent projects, extensions |
| `remoteStore` | Browser remote server config, connection state, server info |
| `remoteDialogVisible` | Remote connection dialog visibility |
| `panelStore` | Active bottom panel (problems, output, debug, terminal, git history) |

`remoteStore` is a plain writable store from `src/lib/browser/remote.ts`; it persists URL/token in `localStorage` and manages the SSE event stream with reconnection.

### Component structure

```
AppShell.tsx
├── TitleBar.tsx            (Tauri window controls only in desktop mode)
├── ActivityBar.tsx
├── Sidebar.tsx             (Explorer, Search, Git, Debug, Extensions, Agent)
├── LayoutGrid.tsx          (multi-column editor/panel layout)
│   ├── EditorArea / tabs / Monaco
│   ├── AgentPane / AgentCenter
│   └── PanelArea (Problems, Output, Debug Console, Terminal, Git History)
├── StatusBar.tsx           (branch, problems, terminal toggle, remote, zoom, cursor)
├── ToastContainer.tsx
├── RemoteDialog.tsx        (browser remote server connection + remote folder)
└── Lazy overlays:
    ├── CommandPalette.tsx
    ├── QuickOpen.tsx
    ├── SymbolSearch.tsx
    ├── SettingsModal.tsx
    ├── ExtensionGallery.tsx
    ├── WindowPromptModal.tsx
    ├── QuickPickModal.tsx
    ├── InputBoxModal.tsx
    ├── LocalInputBoxModal.tsx
    ├── DiffViewerOverlay.tsx
    ├── ResourceMetrics.tsx
    ├── AgentCenter.tsx
    └── ErrorOverlay.tsx
```

### Theming

Themes are implemented with CSS custom properties defined in `src/app.css` (and startup theme selection in `src/app/layout.tsx`). Built-in themes include dark, light, and high-contrast; the active theme is stored in `localStorage` through the settings store.

### Build system

- **Next.js 16** with App Router and static export
- **React 19** + TypeScript
- **Zustand**
- **Monaco Editor** and **xterm.js** (lazy loaded)
- **@tabler/icons-react** named imports
- **Vitest** for unit tests
- **ESLint** and **Prettier**

### Code splitting

Heavy modules are loaded on demand:

- Monaco and xterm.js via dynamic imports
- Overlays via `React.lazy` + dynamic imports in `AppShell`
- Lazy sidebar views (`SearchView`, `GitView`, `DebugView`, `ExtensionView`)

## Getting Started

```bash
# Install dependencies
npm install

# Desktop development (starts Next.js + Tauri)
npm run tauri:dev

# Browser development only
npm run dev

# Remote backend for browser mode
npm run server

# Type-check
npm run check

# Unit tests
npm test

# Production static build
npm run build
```

See [Getting Started](../docs/getting-started/getting-started.md) and [Browser and Remote Backend](../docs/architecture/remote-development.md) for more details.

## License

MIT
