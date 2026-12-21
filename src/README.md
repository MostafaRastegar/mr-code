# MRCode Frontend (`src/`)

This directory contains the Next.js (React) frontend for MRCode, statically exported and integrated with the Tauri desktop framework.

## Architecture

The frontend is organized into several layers:

```
src/
├── app/              # Next.js App Router (layout.tsx, page.tsx, globals.css)
├── components/       # React UI components (AppShell.tsx root)
├── stores/           # Zustand-backed global stores
├── lib/              # Utilities, helpers, and API clients
└── app.css           # Global theme CSS custom properties
```

### State Management

Global state is managed through **Zustand-backed stores** in `src/stores/`:

| Store | Purpose |
|-------|---------|
| `editorStore` | Open documents, active editor, cursor positions |
| `workspaceStore` | File tree, workspace roots, expanded folders |
| `settingsStore` | User preferences, theme, font size, keybindings |
| `terminalStore` | Terminal sessions, active terminal, PTY state |
| `extensionStore` | Loaded extensions, contributed commands, views |

### Component Structure

```
┌─────────────────────────────────────────┐
│              App Shell                   │
│  ┌─────────────────────────────────────┐│
│  │  Title Bar / Menu Bar               ││
│  ├─────────────────────────────────────┤│
│  │  ┌─────────┐ ┌───────────────────┐  ││
│  │  │ Sidebar │ │   Editor Area     │  ││
│  │  │ (file   │ │  (Monaco Editor   │  ││
│  │  │ tree,   │ │   + tabs)         │  ││
│  │  │ search) │ │                   │  ││
│  │  └─────────┘ └───────────────────┘  ││
│  ├─────────────────────────────────────┤│
│  │  Panel Area (terminal, problems)    ││
│  ├─────────────────────────────────────┤│
│  │  Status Bar                         ││
│  └─────────────────────────────────────┘│
└─────────────────────────────────────────┘
```

### Theming System

MRCode supports three built-in themes:

- **Dark** (default) -- VS Code Dark+ inspired
- **Light** -- VS Code Light+ inspired
- **High Contrast** -- Accessibility-focused high contrast

Themes are implemented via CSS custom properties defined in `src/themes/`. The theme is applied at runtime by setting CSS variables on the document root. A theme detection script runs in `index.html` before any CSS renders to prevent flash-of-unstyled-content.

### IPC Communication

The frontend communicates with the Rust backend via Tauri's IPC system:

```typescript
import { invoke } from '@tauri-apps/api/core';

// Call a Rust command
const result = await invoke('open_file', { path: '/path/to/file.rs' });
```

Events flow bidirectionally:
- **Frontend -> Rust**: `invoke()` for commands
- **Rust -> Frontend**: `emit()` / `listen()` for events

### Build System

- **Next.js 16** -- App Router with static export (`output: 'export'`)
- **React 19** -- Component framework
- **Zustand** -- Global state management
- **@tabler/icons-react** -- Icons
- **TypeScript** -- Type safety
- **Next.jsst** -- Unit testing

### Code Splitting

Heavy modules are split into separate chunks and loaded on demand:
- Monaco Editor and xterm.js via dynamic imports
- Off-screen overlays via React.lazy + dynamic imports
- Icons are tree-shaken named imports from `@tabler/icons-react`

## Getting Started

```bash
# Install dependencies
npm ci

# Start development server (requires Tauri dev backend)
npm run tauri:dev

# Type-check
npm run check

# Run unit tests
npm run test

# Build for production
npm run build
```

## License

MIT
