'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef } from 'react';

import { clearWindowPrompt, type WindowPrompt } from '../stores/windowPrompt';
import { focusTrap } from '../lib/focus-trap';
import './WindowPromptModal.css';

export interface WindowPromptModalProps {
  prompt: WindowPrompt;
}

export default function WindowPromptModal({ prompt }: WindowPromptModalProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const promptRef = useRef(prompt);
  promptRef.current = prompt;

  async function choose(action?: string) {
    const currentPrompt = promptRef.current;
    try {
      if (currentPrompt.kind === 'local' && currentPrompt.resolve) {
        currentPrompt.resolve(action);
      } else {
        await invoke('window_message_action', {
          requestId: currentPrompt.id,
          action,
        });
      }
    } catch (error) {
      console.error('[WindowPromptModal] Failed to respond to message:', error);
    } finally {
      clearWindowPrompt();
    }
  }

  useEffect(() => {
    if (!overlayRef.current) return;
    const action = focusTrap(overlayRef.current, {
      onEscape: () => choose(undefined),
    });
    primaryButtonRef.current?.focus();
    return () => action.destroy();
  }, []);

  const cancelLabel = prompt.cancelLabel || 'Cancel';
  const showCancel = prompt.actions.length > 0 && prompt.showCancelButton !== false;
  const visibleActions = showCancel
    ? prompt.actions.filter((action) => {
        const normalized = action.trim().toLowerCase();
        return normalized !== 'cancel' && normalized !== cancelLabel.trim().toLowerCase();
      })
    : prompt.actions;

  return (
    <div
      ref={overlayRef}
      className="prompt-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="window-prompt-title"
    >
      <div className="prompt-modal">
        <header className={`level-${prompt.level}`}>
          <h2 id="window-prompt-title">
            {prompt.level === 'error'
              ? 'Error'
              : prompt.level === 'warning'
                ? 'Warning'
                : 'Information'}
          </h2>
        </header>
        <main>
          <p>{prompt.message}</p>
          {prompt.detail && <pre className="prompt-detail">{prompt.detail}</pre>}
        </main>
        <footer>
          {prompt.actions.length === 0 && (
            <button
              ref={primaryButtonRef}
              className="action"
              onClick={() => choose(undefined)}
            >
              OK
            </button>
          )}
          {visibleActions.map((action) => (
            <button
              key={action}
              ref={primaryButtonRef}
              className="action"
              onClick={() => choose(action)}
            >
              {action}
            </button>
          ))}
          {showCancel && (
            <button
              ref={visibleActions.length === 0 ? primaryButtonRef : undefined}
              className="secondary"
              onClick={() => choose(prompt.cancelLabel)}
              aria-label="Cancel prompt"
            >
              {cancelLabel}
            </button>
          )}
          {prompt.secondaryLabel && (
            <button
              className="tertiary"
              onClick={() => choose(undefined)}
              aria-label="Cancel"
            >
              {prompt.secondaryLabel}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
