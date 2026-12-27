import { writable, get } from '../lib/store';

export interface ProgressEntry {
  id: string;
  title?: string;
  message?: string;
  location?: unknown;
  cancellable: boolean;
  increment?: number;
  percent?: number;
}

const store = writable<ProgressEntry[]>([]);

export function startProgress(entry: ProgressEntry): void {
  store.update((entries) => [...entries.filter((item) => item.id !== entry.id), entry]);
}

export function updateProgress(
  id: string,
  update: { message?: string; increment?: number }
): void {
  store.update((entries) =>
    entries.map((entry) => {
      if (entry.id !== id) return entry;
      const nextPercent =
        typeof update.increment === 'number'
          ? Math.max(0, Math.min(100, (entry.percent ?? 0) + update.increment))
          : entry.percent;
      return {
        ...entry,
        message: update.message ?? entry.message,
        percent: nextPercent,
      };
    })
  );
}

export function endProgress(id: string): void {
  store.update((entries) => entries.filter((entry) => entry.id !== id));
}

export function getProgressEntry(id: string): ProgressEntry | undefined {
  return get(store).find((entry) => entry.id === id);
}

export const progressStore = store;

export default progressStore;
