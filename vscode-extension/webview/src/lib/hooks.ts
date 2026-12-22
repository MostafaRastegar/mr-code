'use client';

import { useSyncExternalStore } from 'react';
import { get, type SubscribableStore } from './store';
import {
  getMonacoInstance,
  subscribeMonacoInstance,
} from './monaco-instance';

export function useStoreValue<T>(store: SubscribableStore<T>): T {
  return useSyncExternalStore(
    (onChange) => store.subscribe(() => onChange()),
    () => get(store),
    () => get(store)
  );
}

export function useStoreSelector<T, S>(
  store: SubscribableStore<T>,
  selector: (state: T) => S
): S {
  return useSyncExternalStore(
    (onChange) => store.subscribe(() => onChange()),
    () => selector(get(store)),
    () => selector(get(store))
  );
}

export function useMonacoInstance(): any | null {
  return useSyncExternalStore(
    subscribeMonacoInstance,
    getMonacoInstance,
    () => null
  );
}
