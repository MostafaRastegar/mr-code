'use client';

import { IconAlertTriangle, IconCommand, IconTrash } from '@tabler/icons-react';
import type { BtwEntry } from './helpers';
import { AgentMarkdown } from '../AgentMarkdown';

interface AgentBtwPanelProps {
  activeBtwEntries: BtwEntry[];
  clearBtwChat: () => void;
}

export function AgentBtwPanel({ activeBtwEntries, clearBtwChat }: AgentBtwPanelProps) {
  return (
    <div className="forge-tab-panel forge-btw-panel">
      <div className="forge-panel-head">
        <div>
          <h2 className="forge-panel-title">Ask</h2>
          <p className="forge-panel-sub">
            Ask a quick question from this session's context without changing the
            conversation. Use the composer below — it is isolated until you return to
            Chat.
          </p>
        </div>
        <div className="forge-btw-head-actions">
          <button
            className="agent-btn secondary"
            onClick={clearBtwChat}
            disabled={activeBtwEntries.length === 0}
            title="Clear side-question chat"
          >
            <IconTrash size={12} /> Clear chat
          </button>
        </div>
      </div>
      <div className="forge-btw-hint">
        <IconCommand size={13} />
        <span>
          Type your question below or start with <code>/btw</code>. Press Enter to ask.
        </span>
      </div>
      <div className="forge-btw-list">
        {activeBtwEntries.length === 0 && (
          <div className="agent-placeholder">
            Type a quick question in the composer below and press Enter. The answer is
            generated from this session's context only and is not added to the main chat.
            Switch back to the Chat tab to resume normally.
          </div>
        )}
        {activeBtwEntries.map((entry) => (
          <article className="forge-btw-entry" key={entry.id}>
            <div className="forge-btw-question">
              <span className="forge-btw-role">You</span>
              <div>{entry.question}</div>
            </div>
            <div className="forge-btw-answer">
              <span className="forge-btw-role">Ask</span>
              {entry.loading ? (
                <div className="forge-btw-loading">
                  <span className="db-spinner" /> Thinking…
                </div>
              ) : entry.error ? (
                <div className="db-error-banner">
                  <IconAlertTriangle size={14} />
                  <span>{entry.error}</span>
                </div>
              ) : (
                <AgentMarkdown text={entry.answer ?? ''} />
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
