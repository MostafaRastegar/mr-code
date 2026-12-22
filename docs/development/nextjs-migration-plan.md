> **Historical migration document:** The Svelte → Next.js migration described here is complete. This file is kept for historical context; current conventions are in [AGENTS.md](../../AGENTS.md) and `src/README.md`.

# Next.js Migration Plan

Port the MRCode frontend from Svelte 4 + Vite to Next.js (App Router, static export)
while keeping the Rust/Tauri backend and extension host unchanged. The port must use
Zustand for state, `@tabler/icons-react` for icons, and leave no trace of Svelte.

## Goals & Constraints

- Next.js App Router with `output: 'export'` so the frontend stays a static bundle loaded
  by Tauri (`frontendDist` points to `out/`). No Node server at runtime.
- Low RAM/CPU: minimal dependencies, no runtime CSS-in-JS, no `next/font` network fetches,
  tree-shaken icon imports, root shell mounted with `next/dynamic({ ssr: false })` and heavy UI
  (Monaco, xterm, overlays) lazy-loaded via dynamic `import()`, `React.lazy` + `Suspense`, and idle
  prefetch, Monaco/xterm instances kept in refs/module singletons (never React state),
  Zustand selectors for fine-grained subscriptions, imperative DOM updates for high-frequency events.
- Icons: `@tabler/icons-react` named imports only.
- State: Zustand vanilla stores (`createStore` from `zustand/vanilla`) with `useStoreValue` /
  `useStoreSelector` hooks (`useSyncExternalStore`) in React; the Monaco editor instance lives in a
  module singleton (`src/lib/monaco-instance.ts`) exposed through `useMonacoInstance`.
- Zero Svelte: no `.svelte` files, packages, configs, scripts, plugins, keywords or docs references.

## Codebase Findings (codebase-memory-mcp)

- 38 `.svelte` components (~11.8k lines), 78 TS files (~8.9k lines), 15 store files.
- `svelte/store` imported in 25 files; `svelte` imports in 30 files; `svelte/transition` in 1 file
  (`ToastContainer`); 74 reactive `$:` labels; 59 `$store` auto-subscriptions; 98 `bind:`/`use:`/transition uses.
- `lucide-svelte` used in 9 files.
- Tauri: 111 `invoke()` calls, 22 `listen()` calls across the frontend; backend stays intact.
- Vite-specific code to replace: `?worker` dynamic imports in `src/main.ts` for Monaco workers.
- `src/lib/app-shell/controller.ts`, `src/lib/startup/*`, `src/lib/language-features/*`,
  `src/lib/monaco-wasm-provider.ts`, `src/lib/wasm-tokenizer.ts` are plain TS and mostly reusable.

## Phases

### Phase 0 — Next.js scaffolding
- Add `next`, `react`, `react-dom`, `zustand`, `@tabler/icons-react`; remove all Svelte/Vite-only deps.
- `next.config.ts`: `output: 'export'`, `images: { unoptimized: true }`,
  `experimental.optimizePackageImports: ['@tabler/icons-react']`, `poweredByHeader: false`.
- `app/layout.tsx`: metadata from `index.html`, inline pre-hydration theme script, global CSS.
  `app/page.tsx`: client-side mount of the app shell.
- Update `tsconfig.json` (Next.js settings, keep `$lib/*` and `$components/*` path aliases).
- `src-tauri/tauri.conf.json`: `beforeDevCommand`/`devUrl` (1420) / `beforeBuildCommand` / `frontendDist: "../out"`.
- Scripts: `dev: next dev -p 1420`, `build: next build`, `check: tsc --noEmit`.

### Phase 1 — State layer (Zustand)
- Replace `svelte/store` usage in `src/stores/*` and `src/lib/*` with Zustand vanilla stores.
- Keep a small adapter (`writable`-like helper) where it reduces churn; components use `useStore(store, selector)`.
- Rewrite tests (`workspace.test.ts`) against the new store API.

### Phase 2 — Icons
- Replace `lucide-svelte` with `@tabler/icons-react` across 9 files using named imports only.

### Phase 3 — Components (Svelte → React TSX)
- Port leaf components first, then panels, then the app shell (`App.svelte` → client shell component).
- Convert `<style>` blocks to plain CSS files/imports, preserving CSS custom properties.
- Replace Svelte reactivity/lifecycle/slots/bindings with React hooks, props, children and refs.
- Replace `svelte/transition` with CSS transitions (`ToastContainer`).
- Replace `?worker` imports with `new Worker(new URL(..., import.meta.url), { type: 'module' })`.
- Monaco and xterm loaded with dynamic `import()`; lazy overlays use `React.lazy` + `Suspense`
  inside the client-only shell (`next/dynamic(..., { ssr: false })` at the page root).

### Phase 4 — Remove Svelte
- Delete `.svelte` files, `svelte.config.js`, `vite.config.ts`, `index.html`, `src/vite-env.d.ts`,
  `tsconfig.node.json` if unused.
- Clean `package.json`, `.eslintrc.json`, `.prettierrc`, `vitest.config.ts`, `tsconfig.json`,
  `AGENTS.md`, `README.md`, docs, keywords.
- Final audit: `grep -ri svelte` across the repo excluding `node_modules` and lockfiles.
  Intentional exception: `.svelte` file-extension recognition for editor language/icon support, plus
  the migration plan/conventions documents themselves.

### Phase 5 — Verification
- `npx tsc --noEmit`
- `npm run build` (static `out/`, check chunk sizes)
- `cd src-tauri && cargo check`
- `cd extension-host && npx tsc --noEmit`
- `npm test`
- `npm run tauri:dev` / `tauri:build` smoke check
- Confirm no Svelte remnants.

## Found Skills (via find-skills)

- `vercel-labs/agent-skills@vercel-react-best-practices` (official, ~1M installs)
- `vercel-react-kit.surge.sh@nextjs-app-router-patterns` (~214K)
- `vercel-react-kit.surge.sh@nextjs` (~196K)
- `vercel-react-kit.surge.sh@react-performance-optimization` (~188K)

Not used: `nextjs-server-components` (app is client-side), `tabler/tabler@tabler` (low installs;
official Tabler React docs are sufficient).


## Status (2026-12-21)

Migration phases 0–4 are complete. Phase 5 verification results:

- `npx tsc --noEmit` — passed.
- `npm run build` — passed; static export generated in `out/`.
- `npx vitest run` — 14 tests passed (`workspace.test.ts` + `store.test.ts`).
- `npm run lint` — 0 errors (19 existing `react-hooks/exhaustive-deps` warnings).
- `cd extension-host && npx tsc --noEmit` — passed.
- `cd src-tauri && cargo check` — passed.
- `npm run tauri:dev` smoke test under Xvfb — app launched, Next dev served `/` with 200,
  backend session reached `Ready`, and the extension host reported `Ready`.
- `npx tauri build --no-bundle` — release binary built at `target/release/mrcode`.
- `npx tauri build --bundles deb` — Linux package built at
  `target/release/bundle/deb/MRCode_0.3.0_amd64.deb`.
- Browser runtime check (dev server and static `out/`) — no console errors or 404s, no error
  overlay, startup reaches `Ready`, and interactive store updates work.

Remaining optional packaging work outside this environment: platform-specific installers for
macOS/Windows and non-deb Linux bundle formats.
