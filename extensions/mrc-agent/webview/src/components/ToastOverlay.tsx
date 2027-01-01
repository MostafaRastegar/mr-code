'use client';

import { IconAlertTriangle, IconCircleCheck, IconInfoCircle, IconX } from '@tabler/icons-react';
import { toastStore } from '../lib/error-handler';
import { useStoreValue } from '../lib/hooks';
import './ToastOverlay.css';

export default function ToastOverlay() {
  const toasts = useStoreValue(toastStore);
  if (toasts.length === 0) return null;

  return (
    <div className="mrc-toast-overlay" role="status" aria-live="polite">
      {toasts.map((toast) => {
        const Icon =
          toast.type === 'success'
            ? IconCircleCheck
            : toast.type === 'error' || toast.type === 'warning'
              ? IconAlertTriangle
              : IconInfoCircle;
        return (
          <div key={toast.id} className={`mrc-toast mrc-toast-${toast.type}`}>
            <Icon size={15} className="mrc-toast-icon" />
            <div className="mrc-toast-body">
              <span>{toast.message}</span>
              {toast.details && <small>{toast.details}</small>}
            </div>
            <button
              type="button"
              className="mrc-toast-close"
              title="Dismiss"
              aria-label="Dismiss notification"
              onClick={() => toastStore.dismiss(toast.id)}
            >
              <IconX size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
