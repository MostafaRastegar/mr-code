'use client';

import { useMemo } from 'react';
import { IconArrowLeft, IconPlayerStop, IconRobot } from '@tabler/icons-react';
import { agentStore, type AgentMessage } from '../../stores/agent';
import { useStoreSelector } from '../../lib/hooks';
import {
  closeChildSession,
  stopChildSession,
} from '../../lib/agent/controller';
import { showConfirmPrompt } from '../../stores/windowPrompt';
import VirtualMessageList from '../VirtualMessageList';
import { MessageView } from './MessageView';
import { AgentActivityGroup } from './AgentActivityGroup';
import { buildChatItems } from './helpers';

export function AgentSubagentView() {
  const viewingSessionId = useStoreSelector(agentStore, (state) => state.viewingSessionId);
  const viewingMessages = useStoreSelector(agentStore, (state) => state.viewingMessages);
  const viewingLoading = useStoreSelector(agentStore, (state) => state.viewingLoading);
  const childSessions = useStoreSelector(agentStore, (state) => state.childSessions);
  const activeSessions = useStoreSelector(agentStore, (state) => state.activeSessions);

  const child = childSessions.find((session) => session.id === viewingSessionId);
  const running = Boolean(viewingSessionId && activeSessions[viewingSessionId]);
  const chatItems = useMemo(() => buildChatItems(viewingMessages), [viewingMessages]);

  const handleStop = async () => {
    if (!viewingSessionId) return;
    const label = child?.title || child?.agent || viewingSessionId;
    const confirmed = await showConfirmPrompt(`Stop subagent "${label}"?`, {
      level: 'warning',
      confirmLabel: 'Stop',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;
    await stopChildSession(viewingSessionId);
  };

  return (
    <div className="agent-subagent-view">
      <div className="agent-subagent-header">
        <button type="button" className="agent-mini-btn" onClick={() => closeChildSession()}>
          <IconArrowLeft size={12} /> Back
        </button>
        <span className="agent-subagent-title">
          <IconRobot size={13} />
          {child?.agent ?? 'subagent'}
          {child?.title ? ` · ${child.title}` : ''}
        </span>
        {running && (
          <button
            type="button"
            className="agent-mini-btn danger"
            title="Stop subagent"
            onClick={() => void handleStop()}
          >
            <IconPlayerStop size={12} /> Stop
          </button>
        )}
      </div>
      <VirtualMessageList
        key={viewingSessionId ?? 'subagent'}
        className="agent-messages agent-subagent-messages"
        ariaLabel="Subagent messages"
        items={chatItems}
        getKey={(item) => item.key}
        estimateHeight={140}
        overscan={4}
        followKey={`${viewingSessionId ?? ''}:${chatItems.length}:${running ? 'running' : 'idle'}`}
        renderItem={(item, index) => {
          if (item.kind === 'activity') {
            return (
              <AgentActivityGroup
                messages={(item.messages ?? []) as AgentMessage[]}
                active={running && index === chatItems.length - 1}
              />
            );
          }
          const message = item.message;
          if (!message) return null;
          return <MessageView message={message as AgentMessage} />;
        }}
        emptyState={
          <div className="agent-placeholder">
            {viewingLoading ? 'Loading subagent messages…' : 'No messages yet.'}
          </div>
        }
      />
    </div>
  );
}
