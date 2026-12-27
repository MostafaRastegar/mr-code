'use client';

import { useEffect, useRef, useState } from 'react';
import { useStoreValue } from '../lib/hooks';
import { debugConsole } from '../lib/stores';
import { evaluateDebugExpression, pushDebugConsole } from '../lib/debug-events';
import { IconChevronRight, IconMessage, IconTrash } from '@tabler/icons-react';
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

  async function handleSubmit(event: { preventDefault: () => void }) {
    event.preventDefault();
    const expression = inputValue.trim();
    if (!expression) return;
    pushDebugConsole(`> ${expression}`);
    setInputValue('');
    try {
      const result = await evaluateDebugExpression(expression);
      pushDebugConsole(`← ${result}`);
    } catch (error) {
      pushDebugConsole(`Error: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      void handleSubmit(event as unknown as { preventDefault: () => void });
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
          <IconTrash size={14} />
        </button>
      </div>

      <div className="console-content" ref={consoleContainer}>
        {messages.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon"><IconMessage size={28} stroke={1.5} /></span>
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

      <form className="console-input" onSubmit={(event) => void handleSubmit(event)}>
        <div className="input-wrapper">
          <span className="prompt"><IconChevronRight size={15} /></span>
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
