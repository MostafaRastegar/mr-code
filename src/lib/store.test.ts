import { describe, expect, it } from 'vitest';
import { derived, get, writable } from './store';

describe('writable', () => {
  it('notifies subscribers when update mutates and returns the same state object', () => {
    const store = writable({ count: 0 });
    let notifications = 0;
    let latest = get(store);
    store.subscribe((state) => {
      notifications += 1;
      latest = state;
    });

    expect(notifications).toBe(1);

    store.update((state) => {
      state.count += 1;
      return state;
    });

    expect(notifications).toBe(2);
    expect(latest.count).toBe(1);
  });

  it('notifies subscribers when set replaces a state object', () => {
    const store = writable({ value: 'a' });
    const seen: string[] = [];
    store.subscribe((state) => seen.push(state.value));

    store.set({ value: 'b' });

    expect(seen).toEqual(['a', 'b']);
  });

  it('derived stores recompute after base store updates', () => {
    const base = writable({ value: 1 });
    const doubled = derived(base, (state) => state.value * 2);

    base.update((state) => {
      state.value = 3;
      return state;
    });

    expect(get(doubled)).toBe(6);
  });
});
