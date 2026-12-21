'use client';

import { useEffect, useRef, useState } from 'react';
import { resolveLocalInputBox, type InputBoxPrompt } from '../stores/windowPrompt';
import { focusTrap } from '../lib/focus-trap';
import './LocalInputBoxModal.css';

export interface LocalInputBoxModalProps {
  request: InputBoxPrompt;
}

export default function LocalInputBoxModal({ request }: LocalInputBoxModalProps) {
  const [value, setValue] = useState(request.value ?? '');
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setValue(request.value ?? '');
  }, [request]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 50);
    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!overlayRef.current) return;
    const action = focusTrap(overlayRef.current, { onEscape: handleCancel });
    return () => action.destroy();
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        resolveLocalInputBox(value);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [value]);

  function handleSubmit() {
    resolveLocalInputBox(value);
  }

  function handleCancel() {
    resolveLocalInputBox(null);
  }

  function handleKeydown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  }

  return (
    <div
      ref={overlayRef}
      className="input-overlay"
      onClick={handleCancel}
      role="presentation"
      tabIndex={-1}
    >
      <div
        className="input-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="input-header">
          <h2>{request.prompt}</h2>
        </div>

        <div className="input-body">
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={request.placeholder ?? ''}
            onKeyDown={handleKeydown}
          />
        </div>

        <div className="input-footer">
          <button className="btn-secondary" onClick={handleCancel}>
            Cancel
          </button>
          <button className="btn-primary" onClick={handleSubmit}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
