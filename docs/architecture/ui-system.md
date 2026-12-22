# UI System Design

## Overview

MRCode's UI is built with **Next.js 16 (React 19)** running inside Tauri's WebView, providing:

- **Familiar web technologies**: HTML, CSS, TypeScript
- **Reactive state management**: Zustand-backed stores with compile-time optimisations
- **VS Code theme compatibility**: CSS custom properties mapped to VS Code color tokens
- **VS Code UI parity**: Same layout, panels, and interactions as VS Code
- **Accessibility**: ARIA roles, keyboard navigation, focus management
- **Lazy loading**: Modals and overlays loaded on demand via dynamic imports

## Component Architecture

### Main Layout

```
┌──────────────────────────────────────────────────────────────┐
│ Title Bar                                                    │
├──┬───────────────────────────────────────────────────────────┤
│A │ Tabs: file1.rs | file2.rs [+]                            │
│c ├───────────────────────────────────────────────────────────┤
│t │ Breadcrumbs: src > file1.rs                              │
│i ├───────────────────────────────────────────────────────────┤
│v │ Editor Group (Monaco)                                    │
│i │                                                          │
│t ├──────────────── split ──────────────────────────────────  │
│y │ Editor Group 2                                           │
│B ├───────────────────────────────────────────────────────────┤
│a │ Panel: Terminal | Problems | Output | Debug Console      │
│r └───────────────────────────────────────────────────────────┘
│ Status Bar: Ln 42, Col 16 | UTF-8 | Rust | main             │
└──────────────────────────────────────────────────────────────┘
```

### Component Tree

```
AppShell.tsx (root + error boundary)
├── ActivityBar.tsx      (icon sidebar)
├── Sidebar.tsx          (Explorer, Search, Git, Extensions)
│   ├── TreeItemView.tsx
│   ├── SearchView.tsx
│   ├── GitView.tsx
│   │   └── BranchSwitcher.tsx
│   └── ExtensionView.tsx
├── EditorArea.tsx       (tab bar + Monaco editors)
│   └── DiffViewer.tsx
├── PanelArea.tsx        (terminal, problems, output, debug)
│   ├── DebugConsole.tsx
│   └── ProblemsPanel.tsx
├── StatusBar.tsx
└── Lazy-loaded overlays:
    ├── CommandPalette.tsx
    ├── QuickOpen.tsx
    ├── SymbolSearch.tsx
    ├── QuickPickModal.tsx
    ├── WindowPromptModal.tsx
    ├── SettingsModal.tsx
    ├── ExtensionGallery.tsx
    └── ResourceMetrics.tsx
```

## Key Components

### ActivityBar

Activity bar items come from the command/activity registry. Clicking Explorer/Search/SCM changes `activeActivity`; Extensions opens the gallery overlay; Agent opens the agent pane.

```tsx
'use client';

import { useStoreValue } from '../lib/hooks';
import { activeActivity } from '../lib/activity-store';

export function ActivityButton({ id, title }: { id: string; title: string }) {
  const current = useStoreValue(activeActivity);
  return (
    <button
      className={`activity-item${current === id ? ' active' : ''}`}
      onClick={() => activeActivity.set(id)}
      title={title}
      aria-label={title}
      aria-pressed={current === id}
    >
      {title}
    </button>
  );
}
```

### EditorArea and Monaco

Monaco is loaded dynamically and managed by refs inside `EditorArea`/`LayoutGrid`. File content is read and saved through `invoke` from `src/lib/tauri.ts`, so the same code works in desktop Tauri and browser mode.

```tsx
'use client';

import { useEffect, useRef } from 'react';
import { invoke } from '../lib/tauri';

export function EditorSurface({
  path,
  content,
  language,
}: {
  path: string;
  content: string;
  language: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let disposed = false;
    let editor: import('monaco-editor').editor.IStandaloneCodeEditor | null = null;

    (async () => {
      const monaco = await import('monaco-editor');
      if (disposed || !containerRef.current) return;
      editor = monaco.editor.create(containerRef.current, {
        value: content,
        language,
        automaticLayout: true,
      });
      editor.onDidChangeModelContent(async () => {
        await invoke('update_text_document', {
          path,
          content: editor?.getValue() ?? '',
        });
      });
    })();

    return () => {
      disposed = true;
      editor?.dispose();
    };
  }, [path, content, language]);

  return <div ref={containerRef} className="editor-container" />;
}
```

### CommandPalette

The palette is lazy-loaded, loads commands from the registry, filters by label/category, and dispatches through `executeCommand` in `src/lib/command-dispatcher.ts`. Existing implementation in `src/components/CommandPalette.tsx` also listens for command registry updates through `listen()`.

```tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import { registryCommands } from '../lib/contracts/commands';
import { executeCommand } from '../lib/command-dispatcher';

interface CommandInfo {
  id: string;
  label: string;
  category?: string;
}

export function CommandPalette({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [commands, setCommands] = useState<CommandInfo[]>([]);

  useEffect(() => {
    if (!visible) return;
    void registryCommands.getAllCommands<CommandInfo>().then(setCommands);
  }, [visible]);

  const filtered = useMemo(
    () => commands.filter((cmd) => cmd.label.toLowerCase().includes(query.toLowerCase())),
    [commands, query]
  );

  if (!visible) return null;

  return (
    <div className="overlay" role="dialog" aria-label="Command Palette" onClick={onClose}>
      <div className="palette" onClick={(event) => event.stopPropagation()}>
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          role="combobox"
          aria-expanded="true"
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
            if (event.key === 'Enter' && filtered[0]) {
              void executeCommand(filtered[0].id);
              onClose();
            }
          }}
        />
        <ul role="listbox">
          {filtered.map((cmd) => (
            <li key={cmd.id} role="option" aria-selected="false">
              <button
                onClick={() => {
                  void executeCommand(cmd.id);
                  onClose();
                }}
              >
                {cmd.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
```

### Modals and prompts

`WindowPromptModal`, `QuickPickModal`, `InputBoxModal`, and `LocalInputBoxModal` are lazy-loaded and subscribe to stores in `src/stores/`. Use `showConfirmPrompt()` / `showAlertPrompt()` / `showLocalInputBox()` rather than browser `confirm()`/`alert()`/`prompt()`. Focus-trapped modals use `src/lib/focus-trap.ts`.

### RemoteDialog

`src/components/RemoteDialog.tsx` is shown in browser mode. It edits the URL/token for `mrcode-server`, connects via `src/lib/browser/remote.ts`, displays server info, and opens a server folder through `openWorkspaceFolder()`.

## Theme System

### CSS Custom Properties

All theming uses CSS custom properties mapped to VS Code color tokens, defined in `src/app.css`:

```css
:root {
  --bg-primary: #1e1e1e;
  --bg-secondary: #252526;
  --bg-tertiary: #2d2d2d;
  --text-primary: #cccccc;
  --text-secondary: #858585;
  --border-color: #3e3e42;
  --accent-color: #007acc;
  --error-color: #f44747;
  --warning-color: #cca700;
  --success-color: #4ec9b0;
}
```

### Theme Switching

Themes are applied by updating the CSS custom properties on `:root`. This is compatible with VS Code themes—colors from a VS Code `theme.json` are mapped to the custom property names.

### React Scoped Styles

Each component uses React's scoped `<style>` blocks, which automatically scope CSS to the component instance:

```tsx
<div class="sidebar">
  <slot />
</div>

<style>
  .sidebar {
    background: var(--bg-secondary);
    border-right: 1px solid var(--border-color);
    width: 250px;
    overflow-y: auto;
  }
</style>
```

## State Management

State is managed through Zustand-backed stores in `src/stores/` and `src/lib/store.ts`:

| Store / module | Purpose |
|---|---|
| `editor.ts` | Open files, tabs, active tab, cursor helpers |
| `workspace.ts` | Root path, file tree, selected file, directory loading state |
| `settings-store.ts` | Theme, editor, terminal, and agent preferences |
| `agent.ts` | Agent status, sessions, messages, permissions, catalogs |
| `session.ts` | Session state, workspace folders, recent projects, extensions |
| `layout.ts` | Multi-column layout, panes, sidebar/panel sizes |
| `panel.ts` | Active bottom panel |
| `windowPrompt.ts` | Modal confirm/alert/input/quick-pick state |
| `remoteDialog.ts` | Remote connection dialog visibility |
| `lib/browser/remote.ts` | Remote URL/token, connection state, server info |
| `appError.ts` | Global error boundary state |
| `debug.ts` | Debug sessions and breakpoints |

### Store lifecycle

Components subscribe through `useStoreValue(store)` or `useStoreSelector(store, selector)` from `src/lib/hooks.ts`. For manual subscriptions, always return the unsubscribe function from `useEffect`:

```tsx
'use client';

import { useEffect } from 'react';
import { workspaceStore } from '../stores/workspace';
import { useStoreSelector } from '../lib/hooks';

export function RootPathLabel() {
  const rootPath = useStoreSelector(workspaceStore, (state) => state.rootPath);
  return <span>{rootPath ?? 'No folder'}</span>;
}

export function WorkspaceLogger() {
  useEffect(() => workspaceStore.subscribe((state) => {
    console.log('workspace changed', state.rootPath);
  }), []);
  return null;
}
```

## Lazy Loading

Heavy overlay components are loaded on demand via the app shell controller:

```typescript
// src/lib/app-shell/controller.ts
async function lazyLoad() {
  const [cp, qo, ss, rm, eg, sm] = await Promise.all([
    import('../../components/CommandPalette.tsx'),
    import('../../components/QuickOpen.tsx'),
    import('../../components/SymbolSearch.tsx'),
    import('../../components/ResourceMetrics.tsx'),
    import('../../components/ExtensionGallery.tsx'),
    import('../../components/SettingsModal.tsx'),
  ]);
  // Render the loaded component from React.lazy/Suspense
}
```

This ensures chart.js (in ResourceMetrics), language mode workers, and other heavy dependencies are only loaded when the user opens those panels.

## Error Boundaries

`AppShell.tsx` installs `error` and `unhandledrejection` listeners that store the error in `appErrorStore` and render `ErrorOverlay`, which offers a reload/recovery action.

```tsx
'use client';

import { useStoreValue } from '../lib/hooks';
import { appErrorStore } from '../stores/appError';
import ErrorOverlay from './ErrorOverlay';

export function GlobalErrorOverlay() {
  const error = useStoreValue(appErrorStore);
  if (!error) return null;
  return <ErrorOverlay error={error} />;
}
```

## Extension UI Contributions

Extensions can contribute UI through:

1. **Tree Views**: Custom sidebar panels via `vscode.window.registerTreeDataProvider`
2. **Webviews**: Full HTML/CSS/JS panels via Tauri's webview API
3. **Status Bar Items**: Custom status information via `vscode.window.createStatusBarItem`
4. **Commands**: Registered commands appear in the command palette
5. **Menus**: Context menus, editor menus contributed via `vscode.languages.registerCodeLensProvider`

See [extension-system.md](extension-system.md) for details.
