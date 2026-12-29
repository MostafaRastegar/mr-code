import { useState } from 'react';
import { agentStore } from '../../stores/agent';
import { createSession, generateSideQuestion } from '../../lib/agent/controller';
import type { AgentTabId } from './projections';
import type { BtwEntry } from './helpers';

const ASK_AGENT_STORAGE_KEY = 'mrc-agent-ask-agent-v1';

function readStoredAskAgents(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ASK_AGENT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [sessionId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (sessionId && typeof value === 'string' && value.trim()) {
        result[sessionId] = value.trim();
      }
    }
    return result;
  } catch {
    return {};
  }
}

function persistAskAgents(agents: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ASK_AGENT_STORAGE_KEY, JSON.stringify(agents));
  } catch {
    // storage unavailable
  }
}

export function useAgentBtw(
  activeSessionId: string | null,
  setActiveTab: React.Dispatch<React.SetStateAction<AgentTabId>>
) {
  const [btwEntries, setBtwEntries] = useState<Record<string, BtwEntry[]>>({});
  const [btwAsking, setBtwAsking] = useState(false);
  const [askAgents, setAskAgentsState] = useState<Record<string, string>>(readStoredAskAgents);

  const askAgent = activeSessionId ? askAgents[activeSessionId] ?? null : null;

  function setAskAgent(agentId: string | null) {
    if (!activeSessionId) return;
    setAskAgentsState((current) => {
      const next = { ...current };
      if (agentId) next[activeSessionId] = agentId;
      else delete next[activeSessionId];
      persistAskAgents(next);
      return next;
    });
  }

  async function askBtw(questionArg: string, agentOverride?: string | null) {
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
        const override = agentOverride ?? askAgents[resolvedTarget] ?? null;
        const result = await generateSideQuestion(question, resolvedTarget, override);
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

  return { btwEntries, btwAsking, askBtw, clearBtwChat, askAgent, setAskAgent };
}
