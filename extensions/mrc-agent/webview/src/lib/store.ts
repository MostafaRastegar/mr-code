import { createStore } from 'zustand/vanilla';

export interface WritableStore<T> {
  getState(): T;
  setState(state: T | Partial<T> | ((state: T) => T | Partial<T>)): void;
  getInitialState(): T;
  subscribe(listener: (state: T, prevState: T) => void): () => void;
  set(value: T): void;
  update(updater: (value: T) => T): void;
}

export type Writable<T> = WritableStore<T>;

export interface SubscribableStore<T> {
  subscribe(run: (value: T) => void): () => void;
}

function ensureChanged<T>(next: T, previous: T): T {
  if (!Object.is(next, previous)) {
    return next;
  }
  if (typeof next === 'object' && next !== null) {
    return (Array.isArray(next) ? next.slice() : { ...(next as object) }) as T;
  }
  return next;
}

export function writable<T>(initial: T): WritableStore<T> {
  const store = createStore<T>()(() => initial);
  const baseSubscribe = store.subscribe.bind(store);

  const api = store as unknown as WritableStore<T>;
  api.set = (value: T) => {
    const previous = store.getState();
    store.setState(ensureChanged(value, previous), true);
  };
  api.update = (updater: (value: T) => T) => {
    const previous = store.getState();
    const result = updater(previous);
    store.setState(
      result === previous ? ensureChanged(result, previous) : result,
      true
    );
  };
  api.subscribe = (listener: (value: T, prevState: T) => void) => {
    listener(store.getState(), store.getState());
    return baseSubscribe((state, prevState) => listener(state, prevState));
  };

  return api;
}

export function get<T>(store: SubscribableStore<T> | WritableStore<T>): T {
  if (typeof (store as WritableStore<T>).getState === 'function') {
    return (store as WritableStore<T>).getState();
  }
  let value!: T;
  const unsubscribe = store.subscribe((v) => {
    value = v;
  });
  unsubscribe?.();
  return value;
}

export function derived<S, T>(store: SubscribableStore<S>, fn: (value: S) => T): WritableStore<T>;
export function derived<S, T>(
  stores: SubscribableStore<S>[],
  fn: (values: S[]) => T
): WritableStore<T>;
export function derived<T>(
  stores: SubscribableStore<any>[],
  fn: (values: any[]) => T
): WritableStore<T>;
export function derived(source: any, fn: (...values: any[]) => any): WritableStore<any> {
  const sources: SubscribableStore<any>[] = Array.isArray(source) ? source : [source];
  const compute = () =>
    Array.isArray(source) ? fn(sources.map((s) => get(s))) : fn(get(sources[0]));

  const result = writable<any>(compute());
  const refresh = () => {
    const next = compute();
    if (!Object.is(next, result.getState())) {
      result.set(next);
    }
  };

  for (const s of sources) {
    s.subscribe(refresh);
  }

  return result;
}
