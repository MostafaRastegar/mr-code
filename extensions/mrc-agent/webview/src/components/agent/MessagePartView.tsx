'use client';

import { IconChevronDown, IconChevronRight, IconTool } from '@tabler/icons-react';
import { AgentMarkdown } from '../AgentMarkdown';
import { getTextDirection, textLang } from '../../lib/agent/text-direction';
import type { AgentMessagePart } from '../../stores/agent';
import {
  renderToolOutput,
  toolContentText,
  toolStatus,
  toolSummary,
} from './helpers';

interface MessagePartViewProps {
  part: AgentMessagePart;
}

export function MessagePartView({ part }: MessagePartViewProps) {
  if (!part || typeof part !== 'object') return null;
  if (part.type === 'text') {
    return (
      <div className="agent-part-text">
        <AgentMarkdown text={part.text ?? ''} />
      </div>
    );
  }
  if (part.type === 'reasoning') {
    const reasoningText = part.text ?? '';
    const reasoningDirection = getTextDirection(reasoningText);
    return (
      <details className="agent-part-reasoning">
        <summary>
          <IconChevronRight size={13} /> Thinking
        </summary>
        <div
          className="agent-reasoning-text"
          dir={reasoningDirection}
          lang={textLang(reasoningText)}
        >
          {reasoningText}
        </div>
      </details>
    );
  }
  if (part.type === 'tool') {
    const status = toolStatus(part);
    const summary = toolSummary(part);
    const output = toolContentText(part);
    const errorText = renderToolOutput(part.state?.error);
    const input = part.state?.input;
    const inputText = input ? renderToolOutput(input) : '';
    return (
      <details className={`agent-tool-card status-${status}`} dir="ltr">
        <summary className="agent-tool-header">
          <IconChevronRight className="agent-disclosure-chevron" size={12} />
          <IconTool size={14} />
          <span className="agent-tool-name">{part.name ?? 'tool'}</span>
          <span className="agent-tool-status">{status}</span>
        </summary>
        <div className="agent-tool-body">
          {summary && <pre className="agent-tool-summary">{summary}</pre>}
          {inputText && inputText !== summary && (
            <details className="agent-tool-output">
              <summary>
                <IconChevronDown size={12} /> Input
              </summary>
              <pre>{inputText}</pre>
            </details>
          )}
          {errorText && <pre className="agent-tool-error">{errorText}</pre>}
          {output && output !== errorText && (
            <details className="agent-tool-output">
              <summary>
                <IconChevronDown size={12} /> Output
              </summary>
              <pre>{output}</pre>
            </details>
          )}
        </div>
      </details>
    );
  }
  return null;
}
