'use client';

import { IconChevronRight, IconListCheck, IconLoader2 } from '@tabler/icons-react';
import type { AgentMessage } from '../../stores/agent';
import { ActivityMessagesBody } from './ActivityMessagesBody';
import { activityPartsFromMessages, summarizeActivityParts } from './helpers';

interface AgentActivityGroupProps {
  messages: AgentMessage[];
  active?: boolean;
}

export function AgentActivityGroup({ messages, active = false }: AgentActivityGroupProps) {
  const base = summarizeActivityParts(activityPartsFromMessages(messages));
  const running = active || base.running;
  const label = running ? 'Agent is working…' : base.label;
  const meta = running
    ? base.toolCount > 0
      ? `${base.toolCount} action${base.toolCount === 1 ? '' : 's'}`
      : undefined
    : base.meta;
  return (
    <details className={`agent-activity-group${running ? ' active' : ''}`}>
      <summary className="agent-activity-summary">
        <IconChevronRight className="agent-disclosure-chevron" size={12} />
        {running ? <IconLoader2 size={14} className="forge-spin" /> : <IconListCheck size={14} />}
        <span className="agent-activity-label">{label}</span>
        {meta && <span className="agent-activity-meta">{meta}</span>}
      </summary>
      <div className="agent-activity-body">
        <ActivityMessagesBody messages={messages} />
      </div>
    </details>
  );
}
