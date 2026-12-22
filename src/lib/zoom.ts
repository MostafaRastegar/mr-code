import { writable, get } from './store';
import { isTauriRuntime } from './tauri';
import { getCurrentWebview } from '@tauri-apps/api/webview';

export const ZOOM_LEVELS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5];
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const STORAGE_KEY = 'mrcode-zoom';

function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function loadZoom(): number {
  if (typeof localStorage === 'undefined') return 1;
  const stored = Number(localStorage.getItem(STORAGE_KEY));
  return Number.isFinite(stored) && stored > 0 ? clampZoom(stored) : 1;
}

export const zoomStore = writable<number>(loadZoom());

export async function setZoom(value: number): Promise<void> {
  const next = clampZoom(value);
  zoomStore.set(next);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // Storage unavailable
    }
  }
  if (typeof document === 'undefined') return;
  if (isTauriRuntime()) {
    try {
      await getCurrentWebview().setZoom(next);
      document.documentElement.style.removeProperty('zoom');
      return;
    } catch {
      // Fall through to CSS zoom if native zoom is unavailable.
    }
  }
  document.documentElement.style.setProperty('zoom', String(next));
}

export function zoomIn(): void {
  const current = get(zoomStore);
  const next = ZOOM_LEVELS.find((level) => level > current + 0.001) ?? MAX_ZOOM;
  void setZoom(next);
}

export function zoomOut(): void {
  const current = get(zoomStore);
  const next =
    [...ZOOM_LEVELS].reverse().find((level) => level < current - 0.001) ?? MIN_ZOOM;
  void setZoom(next);
}

export function resetZoom(): void {
  void setZoom(1);
}

export function initializeZoom(): () => void {
  void setZoom(get(zoomStore));

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    if (event.altKey) return;
    const key = event.key;
    if (key === '=' || key === '+' || event.code === 'NumpadAdd') {
      event.preventDefault();
      event.stopPropagation();
      zoomIn();
      return;
    }
    if (key === '-' || key === '_' || event.code === 'NumpadSubtract') {
      event.preventDefault();
      event.stopPropagation();
      zoomOut();
      return;
    }
    if (key === '0' || event.code === 'Numpad0') {
      event.preventDefault();
      event.stopPropagation();
      resetZoom();
    }
  };

  const handleWheel = (event: WheelEvent) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    if (event.deltaY < 0) {
      zoomIn();
    } else if (event.deltaY > 0) {
      zoomOut();
    }
  };

  window.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('wheel', handleWheel, { passive: false });

  return () => {
    window.removeEventListener('keydown', handleKeyDown, true);
    window.removeEventListener('wheel', handleWheel);
  };
}
