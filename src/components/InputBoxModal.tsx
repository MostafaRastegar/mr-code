'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';

import { clearInputBox, type InputBoxState } from '../stores/inputBox';
import { focusTrap } from '../lib/focus-trap';
import './InputBoxModal.css';

export interface InputBoxModalProps {
  request: InputBoxState;
}

export default function InputBoxModal({ request }: InputBoxModalProps) {
  const [value, setValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputEl = useRef<HTMLInputElement | null>(null);
  const overlayEl = useRef<HTMLDivElement | null>(null);
  const lastRequestId = useRef('');
  const cancelRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (request.id !== lastRequestId.current) {
      lastRequestId.current = request.id;
      const nextValue = request.value ?? '';
      setValue(nextValue);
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
        {request.prompt && (
          <header>
            <h2>{request.prompt}</h2>
          </header>
        )}

        <main>
          {request.password ? (
            <input
              ref={inputEl}
              type="password"
              placeholder={request.placeHolder ?? ''}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={handleKeydown}
            />
          ) : (
            <input
              ref={inputEl}
              type="text"
              placeholder={request.placeHolder ?? ''}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={handleKeydown}
            />
          )}
        </main>

        <footer>
          <button onClick={() => void submit()} disabled={submitting}>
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
