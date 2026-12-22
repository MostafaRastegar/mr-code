export interface Toast {
  type: 'error' | 'warning' | 'info' | 'success';
  message: string;
  details?: string;
  duration?: number;
}

function toastHost(): HTMLElement {
  let host = document.querySelector<HTMLElement>('.mrcode-toast-host');
  if (!host) {
    host = document.createElement('div');
    host.className = 'mrcode-toast-host';
    document.body.appendChild(host);
  }
  return host;
}

export const toastStore = {
  show(toast: Toast): string {
    if (typeof document === 'undefined') return '';
    const node = document.createElement('div');
    node.className = `mrcode-toast ${toast.type}`;
    node.textContent = toast.message;
    toastHost().appendChild(node);
    const duration = toast.duration ?? 5000;
    if (duration > 0) {
      window.setTimeout(() => node.remove(), duration);
    }
    return node.className;
  },
  dismiss: () => {},
  clear: () => {
    document.querySelector('.mrcode-toast-host')?.replaceChildren();
  },
};

export function parseError(error: unknown): { message: string; details?: string } {
  if (typeof error === 'string') return { message: error };
  if (error instanceof Error) return { message: error.message, details: error.stack };
  if (error && typeof error === 'object') {
    const record = error as { message?: unknown };
    if (typeof record.message === 'string') return { message: record.message };
    try {
      return { message: JSON.stringify(error), details: JSON.stringify(error, null, 2) };
    } catch {
      return { message: String(error) };
    }
  }
  return { message: String(error) };
}

export function handleError(error: unknown, context?: string): void {
  const { message, details } = parseError(error);
  toastStore.show({
    type: 'error',
    message: context ? `${context}: ${message}` : message,
    details,
  });
}
