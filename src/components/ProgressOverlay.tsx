'use client';

import { invoke } from '../lib/tauri';
import { useStoreValue } from '../lib/hooks';
import { progressStore } from '../stores/progress';
import './ProgressOverlay.css';

export default function ProgressOverlay() {
  const entries = useStoreValue(progressStore);
  if (entries.length === 0) return null;

  return (
    <div className="progress-overlay" role="status" aria-live="polite">
      {entries.map((entry) => (
        <div key={entry.id} className="progress-card">
          <div className="progress-header">
            <span className="progress-title">{entry.title || 'Working...'}</span>
            {entry.cancellable && (
              <button
                type="button"
                className="progress-cancel"
                onClick={() => {
                  void invoke('window_progress_cancel', { progressId: entry.id }).catch(() => {});
                }}
              >
                Cancel
              </button>
            )}
          </div>
          {entry.message && <div className="progress-message">{entry.message}</div>}
          <div className="progress-bar-track">
            <div
              className={`progress-bar-fill${typeof entry.percent === 'number' ? '' : ' indeterminate'}`}
              style={
                typeof entry.percent === 'number' ? { width: `${entry.percent}%` } : undefined
              }
            />
          </div>
        </div>
      ))}
    </div>
  );
}
