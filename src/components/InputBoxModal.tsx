'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';

import { clearInputBox, type InputBoxState } from '../stores/inputBox';
import { focusTrap } from '../lib/focus-trap';
import './InputBoxModal.css';

export interface InputBoxModalProps {
  request: InputBoxState;
}

function buttonIconLabel(icon: unknown, tooltip?: string): string {
  if (typeof icon === 'string' && icon.length > 0 && icon.length <= 2) return icon;
  if (tooltip) return tooltip.slice(0, 2);
  return '⋯';
}

export default function InputBoxModal({ request }: InputBoxModalProps) {
  const [value, setValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputEl = useRef<HTMLInputElement | null>(null);
  const overlayEl = useRef<HTMLDivElement | null>(null);
  const lastRequestId = useRef('');
  const lastSyncedValue = useRef<string | undefined>(undefined);
  const cancelRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (request.id !== lastRequestId.current) {
      lastRequestId.current = request.id;
      const nextValue = request.value ?? '';
      setValue(nextValue);
      lastSyncedValue.current = nextValue;
      setSubmitting(false);
      queueMicrotask(() => {
        const el = inputEl.current;
        if (!el) {
          return;
        }
        el.focus();
        if (request.password) {
          el.setSelectionRange(nextValue.length, nextValue.length);
          return;
        }
        if (request.valueSelection && Array.isArray(request.valueSelection)) {
          const [start, end] = request.valueSelection;
          el.setSelectionRange(start ?? 0, end ?? nextValue.length);
        } else {
          el.select();
        }
      });
    }
  }, [request]);

  useEffect(() => {
    if (
      typeof request.value === 'string' &&
      request.value !== lastSyncedValue.current
    ) {
      lastSyncedValue.current = request.value;
      setValue(request.value);
    }
  }, [request.value]);

  function updateValue(next: string) {
    setValue(next);
    lastSyncedValue.current = next;
    invoke('window_input_box_change', {
      requestId: request.id,
      value: next,
    }).catch(() => {});
  }

  async function submit() {
    if (submitting) {
      return;
    }
    setSubmitting(true);
    try {
      await invoke('window_input_box_submit', {
        requestId: request.id,
        value,
      });
    } catch (error) {
      console.error('[InputBoxModal] Failed to submit value:', error);
    } finally {
      clearInputBox();
    }
  }

  async function cancel() {
    if (submitting) {
      return;
    }
    setSubmitting(true);
    try {
      await invoke('window_input_box_submit', {
        requestId: request.id,
        value: null,
      });
    } catch (error) {
      console.error('[InputBoxModal] Failed to cancel input box:', error);
    } finally {
      clearInputBox();
    }
  }

  cancelRef.current = cancel;

  useEffect(() => {
    const el = overlayEl.current;
    if (!el) {
      return;
    }
    const trap = focusTrap(el, { onEscape: () => void cancelRef.current() });
    return () => trap.destroy();
  }, []);

  function handleKeydown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <div ref={overlayEl} className="inputbox-overlay" role="dialog" aria-modal="true">
      <div className="inputbox-modal">
        {(request.title || request.prompt) && (
          <header>
            {request.title && <h2>{request.title}</h2>}
            {request.prompt && request.title && <p className="inputbox-prompt">{request.prompt}</p>}
            {!request.title && request.prompt && (
              <h2 className="inputbox-prompt-heading">{request.prompt}</h2>
            )}
            {request.step !== undefined && request.totalSteps !== undefined && (
              <span className="inputbox-step">
                {request.step}/{request.totalSteps}
              </span>
            )}
          </header>
        )}

        <main>
          <div className="inputbox-input-row">
            {request.password ? (
              <input
                ref={inputEl}
                type="password"
                placeholder={request.placeHolder ?? ''}
                value={value}
                disabled={!request.enabled}
                onChange={(e) => updateValue(e.target.value)}
                onKeyDown={handleKeydown}
              />
            ) : (
              <input
                ref={inputEl}
                type="text"
                placeholder={request.placeHolder ?? ''}
                value={value}
                disabled={!request.enabled}
                onChange={(e) => updateValue(e.target.value)}
                onKeyDown={handleKeydown}
              />
            )}
            {request.buttons.length > 0 && (
              <div className="inputbox-buttons">
                {request.buttons.map((button, index) => (
                  <button
                    key={index}
                    type="button"
                    title={button.tooltip}
                    aria-label={button.tooltip || `Button ${index + 1}`}
                    disabled={!request.enabled}
                    onClick={() => {
                      invoke('window_input_box_button', {
                        requestId: request.id,
                        buttonIndex: index,
                      }).catch(() => {});
                    }}
                  >
                    {buttonIconLabel(button.icon, button.tooltip)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {request.validationMessage && (
            <div className="inputbox-validation">{request.validationMessage}</div>
          )}
        </main>

        <footer>
          <button onClick={() => void submit()} disabled={submitting || !request.enabled}>
            OK
          </button>
          <button className="secondary" onClick={() => void cancel()} disabled={submitting}>
            Cancel
          </button>
        </footer>
      </div>
    </div>
  );
}
