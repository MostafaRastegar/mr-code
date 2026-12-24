let monacoInstance: any | null = null;
const listeners = new Set<() => void>();

export function setMonacoInstance(instance: any | null): void {
  if (monacoInstance === instance) {
    return;
  }
  monacoInstance = instance;
  listeners.forEach((listener) => listener());
}

export function getMonacoInstance(): any | null {
  return monacoInstance;
}

export function subscribeMonacoInstance(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
