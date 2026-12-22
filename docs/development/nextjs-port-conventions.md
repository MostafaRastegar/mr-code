> **Historical migration guide:** This conversion guide was used during the Svelte → React/Next.js port and is complete. It is kept for reference only.

# Next.js Port — Component Conversion Conventions

This document is for agents converting `src/components/*.svelte` files to React/Next.js.
The project is being ported from Svelte 4 to **Next.js 16 App Router (static export) + React 19**,
with **Zustand-backed stores** and **`@tabler/icons-react`** icons.

## Ground rules

- Only touch the component files assigned to you. Other agents are converting other components concurrently.
- For each assigned `Foo.svelte`, create `src/components/Foo.tsx` and `src/components/Foo.css`
  (copy the `<style>` block), then delete `Foo.svelte`.
- First line of every component: `'use client';`.
- Default-export a React function component with the same name: `export default function Foo(props: FooProps) { ... }`.
- Keep behavior, labels, ARIA attributes, keyboard handlers, CSS class names and CSS custom properties intact.
- No imports from `svelte`, `svelte/*`, `lucide-svelte`. Replace `.svelte` import paths with extensionless imports
  (`import ContextMenu from './ContextMenu'`).
- Do not edit `src/stores/*`, `src/lib/*`, `src/app/*`, or files outside your assigned list.

## Stores (Zustand-backed)

All stores in `src/stores/*`, `src/lib/stores.ts`, `src/lib/settings-store.ts`, `src/lib/error-handler.ts`
(`toastStore`), `src/lib/activity-store.ts` keep their existing API (`subscribe`, `set`, `update`, `get`, custom methods).
In React:

```tsx
import { useStoreValue, useStoreSelector } from '../lib/hooks';
import { editorStore } from '../stores/editor';

const editor = useStoreValue(editorStore); // replaces $editorStore
// or for a single primitive slice (selector must return a stable value):
const activeTabId = useStoreSelector(editorStore, (s) => s.activeTabId);
```

- Replace every `$storeName` in markup/script with the hooked value.
- For `derived(...)` stores, read the derived store the same way (`useStoreValue(derivedStore)`).
- Non-component helper code can still use `get(store)` from `../lib/store`.

## React conversion patterns

| Svelte | React |
|---|---|
| `export let foo = default` / `export let foo: Type` | prop `foo` in `interface FooProps` |
| `$: x = expr` | compute during render (`const x = ...`) or `useMemo` when expensive |
| `onMount(fn)` / `onDestroy(fn)` | `useEffect(() => { fn(); return cleanup; }, [])` |
| `beforeUpdate`/`afterUpdate` | `useEffect` with dependencies |
| `tick()` | `await new Promise<void>((r) => setTimeout(r, 0))` |
| `{#if}` / `{:else}` | ternary / `&&` |
| `{#each items as item (key)}` | `items.map((item) => <... key={key} />)` |
| `{#await p}...{:then v}...{:catch e}...{/await}` | `useState` + `useEffect` with `.then/.catch` (or a small local hook) |
| `class:active={cond}` | `className={...}` combining strings / template literals |
| `style="width: {w}px"` | `style={{ width: `${w}px` }}` |
| `on:click={fn}` on DOM element | `onClick={fn}` (similar for `onChange`, `onKeyDown`, `onMouseEnter`, etc.) |
| `on:click\|stopPropagation` | `onClick={(e) => { e.stopPropagation(); fn(e); }}` |
| `on:click\|preventDefault` | `e.preventDefault()` inside handler |
| `bind:value={v}` | `value={v} onChange={(e) => setV(e.target.value)}` |
| `bind:checked={c}` | `checked={c} onChange={(e) => setC(e.target.checked)}` |
| `bind:this={el}` | `ref` (`useRef<HTMLElement | null>(null)`) |
| `use:action` | ref + `useEffect` |
| `<svelte:window on:keydown={fn} />` | `useEffect(() => { window.addEventListener('keydown', fn); return () => window.removeEventListener('keydown', fn); }, [deps])` |
| `<svelte:component this={Comp} .../>` | `{Comp && <Comp ... />}` (render-phase variable must be capitalized) |
| `transition:fly` / other transitions | CSS animation class in the component CSS |
| `<slot/>` | `children` prop; scoped slot → render function prop |

### Events between components

- If a child Svelte component used `createEventDispatcher()` and `dispatch('resize', detail)`, replace with
  callback props. `ResizeHandle` (already converted) accepts `onResize?: (delta: number) => void` and
  `onResizeEvent?: (event: { delta: number }) => void`.
- If a parent used `on:close={...}` / `on:resize={...}` on a child, pass a callback prop instead
  (e.g. `onClose={...}`, `onResize={...}`) matching whatever prop the child conversion defines.
  If unsure, add a callback prop with the same name prefixed by `on` and document it at the top of the file.
- Props that were declared `export let onClose: () => void` stay callback props (`onClose`).
- `bind:visible={x}` on a child: convert to `visible={x}` plus `onVisibleChange={(v) => setX(v)}` OR if the
  parent only reads it, a plain prop; inspect both files and keep behavior. For child components that mutate
  `visible` directly, define `visible?: boolean`, `onVisibleChange?: (visible: boolean) => void`.

## VirtualList contract (already fixed for consistency)

`VirtualList.tsx` props:

```ts
export interface VirtualListOptions { itemHeight: number; overscan?: number; }
export interface VirtualListProps<T = any> {
  items: T[];
  options?: VirtualListOptions;
  children: (item: T, index: number) => React.ReactNode;
}
```

Sidebar/other consumers render `<VirtualList items={...} options={...}>{(item, index) => (...)}</VirtualList>`.

## Icons — `@tabler/icons-react`

Use named imports only, e.g. `import { IconFile, IconX } from '@tabler/icons-react';`.

| lucide-svelte | @tabler/icons-react |
|---|---|
| `AlertCircle` | `IconAlertCircle` |
| `AlertTriangle` | `IconAlertTriangle` |
| `Info` | `IconInfoCircle` |
| `CheckCircle` | `IconCircleCheck` |
| `X` | `IconX` |
| `Plus` | `IconPlus` |
| `Search` | `IconSearch` |
| `Download` | `IconDownload` |
| `Trash2` | `IconTrash` |
| `Star` | `IconStar` |
| `Users` | `IconUsers` |
| `Power` | `IconPower` |
| `PowerOff` | `IconPowerOff` |
| `Hash` | `IconHash` |
| `File` | `IconFile` |
| `FileText` | `IconFileText` |
| `FileCode` | `IconFileCode` |
| `FileJson` | `IconBraces` |
| `Folder` | `IconFolder` |
| `FolderOpen` | `IconFolderOpen` |
| `Palette` | `IconPalette` |
| `Globe` | `IconGlobe` |
| `Settings` | `IconSettings` |
| `ChevronRight` | `IconChevronRight` |
| `ChevronDown` | `IconChevronDown` |
| `Loader` | `IconLoader2` |
| other icons | closest `Icon*` equivalent |

Icons keep `size={16}` etc. props. For dynamic icon maps (`getIconComponent`), map to Tabler
components and render `{Icon && <Icon size={16} />}`.

## CSS

- Move the `<style>` block content into `Foo.css` unchanged, then `import './Foo.css';` in the TSX.
- Because CSS is now global (not Svelte-scoped), scope any **bare element selectors** (`button`, `input`,
  `h2`, `pre`, etc.) under a component-specific root class, e.g. `.error-panel button { ... }`.
  Class-only selectors are fine as long as names are component-specific; leave shared global classes alone.
- Keep all class names in the TSX identical to the CSS class names.

## Performance requirements

- Keep heavy objects (Monaco editor/models, xterm instances, chart instances) in refs or module singletons —
  never in React/Zustand state.
- Heavy imports stay dynamic (`await import('monaco-editor')`, `await import('@xterm/xterm')` etc.).
- Use functional state updates / refs for high-frequency DOM events (scroll, resize, mousemove, keydown).
- Avoid defining components inside components. Memoize expensive computations with `useMemo`.
- Clean up every timer/listener/observer in `useEffect` cleanup.
