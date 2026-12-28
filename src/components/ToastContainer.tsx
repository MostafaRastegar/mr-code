'use client';

import { toastStore, type Toast } from '../lib/error-handler';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { settingsStore } from '../lib/settings-store';
import {
  IconAlertCircle,
  IconCircleCheck,
  IconInfoCircle,
  IconAlertTriangle,
  IconX,
} from '@tabler/icons-react';
import './ToastContainer.css';

function getIcon(type: Toast['type']) {
  switch (type) {
    case 'error':
      return IconAlertCircle;
    case 'success':
      return IconCircleCheck;
    case 'warning':
      return IconAlertTriangle;
    case 'info':
      return IconInfoCircle;
  }
}

function getIconColor(type: Toast['type']) {
  const style = getComputedStyle(document.documentElement);
  switch (type) {
    case 'error':
      return style.getPropertyValue('--color-toast-error').trim() || '#f44336';
    case 'success':
      return style.getPropertyValue('--color-toast-success').trim() || '#4caf50';
    case 'warning':
      return style.getPropertyValue('--color-toast-warning').trim() || '#ff9800';
    case 'info':
      return style.getPropertyValue('--color-toast-info').trim() || '#2196f3';
  }
}

export default function ToastContainer() {
  const toasts = useStoreValue(toastStore);
  const position = useStoreSelector(
    settingsStore,
    (s) => s.workbench.notificationsPosition
  );

  return (
    <div
      className={`toast-container toast-position-${position}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {toasts.map((toast) => {
        const Icon = getIcon(toast.type);
        return (
          <div key={toast.id} className={`toast toast-${toast.type} toast-enter`}>
            <div className="toast-icon" style={{ color: getIconColor(toast.type) }}>
              <Icon size={20} />
            </div>
            <div className="toast-content">
              <div className="toast-message">{toast.message}</div>
              {toast.details && (
                <details className="toast-details">
                  <summary>Show details</summary>
                  <pre>{toast.details}</pre>
                </details>
              )}
            </div>
            <button
              className="toast-close"
              onClick={() => toastStore.dismiss(toast.id)}
              title="Dismiss"
            >
              <IconX size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
