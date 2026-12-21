'use client';

import { useEffect, useRef, useState } from 'react';
import { useStoreValue } from '../lib/hooks';
import { debugConsole } from '../lib/stores';
import './DebugConsole.css';

export interface DebugConsoleProps {
  visible?: boolean;
}

export default function DebugConsole({ visible = false }: DebugConsoleProps) {
  const messages = useStoreValue(debugConsole);
  const [inputValue, setInputValue] = useState('');
  const consoleContainer = useRef<HTMLDivElement | null>(null);
  const autoScroll = useRef(true);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function scrollToBottom() {
    scrollTimer.current = setTimeout(() => {
      if (consoleContainer.current) {
        consoleContainer.current.scrollTop = consoleContainer.current.scrollHeight;
      }
    }, 0);
  }

  useEffect(() => {
    if (autoScroll.current) {
      scrollToBottom();
    }
  }, [messages]);

  useEffect(() => {
    return () => {
      if (scrollTimer.current) {
        clearTimeout(scrollTimer.current);
      }
    };
  }, []);

  function handleSubmit(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (inputValue.trim()) {
      debugConsole.update((msgs) => [...msgs, `> ${inputValue}`]);

      console.log('[DebugConsole] Evaluating:', inputValue);

      setTimeout(() => {
        debugConsole.update((msgs) => [...msgs, `← undefined`]);
      }, 100);

      setInputValue('');
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      handleSubmit(event);
    }
  }

  function clearConsole() {
    debugConsole.set([]);
  }

  function getMessageType(msg: string): 'input' | 'output' | 'error' | 'info' {
    if (msg.startsWith('>')) return 'input';
    if (msg.startsWith('←')) return 'output';
    if (msg.includes('Error') || msg.includes('error')) return 'error';
    return 'info';
  }

  return (
    <div className="debug-console">
      <div className="header">
        <span className="title">Debug Console</span>
        <button className="clear-btn" onClick={clearConsole} title="Clear Console">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 1a7 7 0 110 14A7 7 0 018 1zM4 7h8v2H4z" />
          </svg>
        </button>
      </div>

      <div className="console-content" ref={consoleContainer}>
        {messages.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">💬</span>
            <p>Debug console ready</p>
            <p className="hint">Type expressions to evaluate during debugging</p>
          </div>
        ) : (
          <div className="messages">
            {messages.map((message, index) => {
              const type = getMessageType(message);
              return (
                <div
                  key={`${index}-${message}`}
                  className={`message ${type}`}
                  aria-hidden={!visible}
                >
                  <pre>{message}</pre>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <form className="console-input" onSubmit={handleSubmit}>
        <div className="input-wrapper">
          <span className="prompt">›</span>
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Evaluate expression..."
            className="input-field"
          />
        </div>
      </form>
    </div>
  );
}
