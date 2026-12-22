# RSC + Client Load Reduction Plan

## Goal

Reduce initial client-side JavaScript and startup work while keeping MRCode fully functional under Tauri and Next.js static export (`output: 'export'`).

Server Components run only at build time in a static export. They cannot execute live Tauri IPC, filesystem, Monaco, xterm, or editor state logic. The optimization therefore focuses on:

- Server-rendered static page shell.
- A small client bootstrap island.
- Real lazy loading of Monaco, xterm, panels, and overlays.
- Removing heavy work from startup.

## Phase 1: Server Component page

- Convert `src/app/page.tsx` to a Server Component with no `'use client'` and no browser-only imports.
- Add `src/components/AppBootstrap.tsx` as a small Client Component:
  - Marks startup booting at module evaluation on the client.
  - Exposes `window.startupController`.
  - Dynamically loads `AppShell` with `ssr: false`.
- Keep `src/app/layout.tsx` as a Server Component; keep theme script and loading screen.
- Render a lightweight wrapper/skeleton from the server page.

## Phase 2: Remove Monaco from initial import graph

- Make `src/lib/monaco-loader.ts` the single runtime entry point:
  - `loadMonaco()` cached dynamic import.
  - `getLoadedMonaco()` sync access for callbacks that run only after Monaco is loaded.
  - `requireMonaco()` helper for callbacks guaranteed to run inside Monaco.
- Replace all static runtime `import * as monaco from 'monaco-editor'` in:
  - `src/lib/language-features.ts`
  - `src/lib/language-features/diagnostics.ts`
  - `src/lib/language-features/monaco-conversions.ts`
  - `src/lib/language-features/monaco-registrar.ts`
  - `src/lib/language-features/provider-client.ts`
  - `src/lib/language-features/provider-clients/*`
  - `src/lib/language-features/registrars/*`
  - `src/lib/git-decorations.ts`
  - `src/lib/monaco-wasm-provider.ts`
  - `src/components/ProblemsPanel.tsx`
  - `src/components/SymbolSearch.tsx`
- Make language-feature registrar methods async so provider registration can `await loadMonaco()`.
- Decouple `src/stores/session.ts` from static `languageFeaturesManager` import via dynamic import on provider/diagnostic events.
- Decouple `src/components/EditorArea.tsx` from static `languageFeaturesManager` import.
- Make `src/stores/editor.ts` model cleanup check already-loaded Monaco instead of triggering an import.
- Remove Monaco loading from `StatusBar` mount path; subscribe to markers only after editor provides a Monaco instance.

## Phase 3: Remove heavy startup work

- Remove `warmupJIT()` and `scheduleBackgroundCompilation()` from the page entry.
- Remove `preloadCriticalModules()` from `AppShellController.initialize()`; stop eager Monaco/xterm preloading.
- Lazy-initialize Monaco in `EditorArea` only when at least one tab/document is open.
- In `PanelArea`:
  - Do not create a terminal during startup.
  - Default active panel to Problems and create a terminal only after Terminal is opened/activated.
  - Lazy-load all panel views with `React.lazy` + `Suspense`.
  - Mount panel views only after they are visited.
- Avoid mounting hidden panel content that loads xterm/Monaco prematurely.

## Phase 4: Lazy overlays and client boundaries

- In `AppShell`, lazy-load conditional modals and overlays:
  - `WindowPromptModal`
  - `QuickPickModal`
  - `InputBoxModal`
  - `LocalInputBoxModal`
  - `DiffViewerOverlay`
  - `ErrorOverlay`
- Remove the eager `prefetchOverlays()` idle prefetch loop.
- Keep stateful/browser-dependent components as Client Components; keep static layout/page/layout as Server Components.

## Phase 5: Verification

- Run `npx tsc --noEmit`.
- Run `cd extension-host && npx tsc --noEmit` only if touched (not expected).
- Run `npm run build` and inspect chunk output to confirm Monaco/xterm are isolated in lazy chunks.
- Do not run Rust/backend tests now unless requested.
- Manually verify startup, opening a folder/file, diagnostics, terminal, overlays, and theme restore.
