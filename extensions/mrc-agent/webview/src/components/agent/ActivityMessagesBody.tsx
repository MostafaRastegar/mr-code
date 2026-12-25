'use client';

import type { AgentMessage, AgentMessagePart } from '../../stores/agent';
import { MessageView } from './MessageView';
import { MessagePartView } from './MessagePartView';

interface ActivityMessagesBodyProps {
  messages: AgentMessage[];
}

export function ActivityMessagesBody({ messages }: ActivityMessagesBodyProps) {
  return (
    <>
      {messages.map((message, messageIndex) => {
        const type = String(message.type ?? message.role ?? '').toLowerCase();
        if (type === 'assistant' || type === 'model') {
          const content: unknown = message.content;
          const parts: AgentMessagePart[] = Array.isArray(content)
            ? (content as AgentMessagePart[])
            : typeof content === 'string' && content.trim()
              ? [{ type: 'text', text: content }]
              : typeof message.text === 'string' && message.text.trim()
                ? [{ type: 'text', text: message.text }]
                : [];
          if (parts.length === 0) return null;
          return (
            <div className="agent-activity-message" key={message.id || `activity-${messageIndex}`}>
              {parts.map((part, index) => (
                <MessagePartView
                  key={`${message.id ?? messageIndex}:${part.id ?? index}`}
                  part={part}
                />
              ))}
            </div>
          );
        }
        return <MessageView key={message.id || `activity-${messageIndex}`} message={message} />;
      })}
    </>
  );
}
