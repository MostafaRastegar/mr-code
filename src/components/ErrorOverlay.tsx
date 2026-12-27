'use client';

import { useEffect } from 'react';
import { clearAppError, type AppErrorState } from '../stores/appError';
import { pushEscapeLayer } from '../lib/escape-stack';
import './ErrorOverlay.css';

export interface ErrorOverlayProps {
  error: AppErrorState;
}

export default function ErrorOverlay({ error }: ErrorOverlayProps) {
  useEffect(() => pushEscapeLayer(() => clearAppError()), []);

  function reloadApp() {
    window.location.reload();
  }

  return (
    <div
      className="error-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="app-error-title"
    >
      <div className="error-panel">
        <h2 id="app-error-title">{error.title}</h2>
        <p>{error.message}</p>
        {error.stack && <pre>{error.stack}</pre>}
        <div className="actions">
          <button onClick={() => clearAppError()}>Dismiss</button>
          <button className="primary" onClick={reloadApp}>
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}
