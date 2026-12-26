import { useState } from 'react';
import { agentStore } from '../../stores/agent';
import { createSession, generateSideQuestion } from '../../lib/agent/controller';
import type { AgentTabId } from './projections';
import type { BtwEntry } from './helpers';

export function useAgentBtw(
  activeSessionId: string | null,
  setActiveTab: React.Dispatch<React.SetStateAction<AgentTabId>>
) {
  const [btwEntries, setBtwEntries] = useState<Record<string, BtwEntry[]>>({});
  const [btwAsking, setBtwAsking] = useState(false);

  async function askBtw(questionArg: string) {
    const question = questionArg.trim();
    if (!question) return;
    setActiveTab('btw');
    setBtwAsking(true);
    try {
      let target = activeSessionId ?? agentStore.getState().activeSessionId;
      if (!target) {
        const created = await createSession();
        target = created?.id ?? agentStore.getState().activeSessionId;
      }
      if (!target) return;
      const resolvedTarget = target;
      const id = `btw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      setBtwEntries((current) => ({
        ...current,
        [resolvedTarget]: [
          ...(current[resolvedTarget] ?? []),
          { id, question, loading: true, createdAt: Date.now() },
        ],
      }));
      try {
        const result = await generateSideQuestion(question, resolvedTarget);
        setBtwEntries((current) => ({
          ...current,
          [resolvedTarget]: (current[resolvedTarget] ?? []).map((entry) =>
            entry.id === id ? { ...entry, loading: false, answer: result.text } : entry
          ),
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setBtwEntries((current) => ({
          ...current,
          [resolvedTarget]: (current[resolvedTarget] ?? []).map((entry) =>
            entry.id === id ? { ...entry, loading: false, error: message } : entry
          ),
        }));
      }
    } finally {
      setBtwAsking(false);
    }
  }

  function clearBtwChat() {
    if (!activeSessionId) return;
    setBtwEntries((current) => ({ ...current, [activeSessionId]: [] }));
  }

  return { btwEntries, btwAsking, askBtw, clearBtwChat };
}
