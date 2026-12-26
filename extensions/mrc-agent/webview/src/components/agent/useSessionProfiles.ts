import { useEffect, useMemo, useRef, useState } from 'react';
import { agentStore, type AgentSession } from '../../stores/agent';
import {
  createSession,
  setSelectedAgent,
  setSelectedModel,
} from '../../lib/agent/controller';
import type { OpenCodeModel } from '../../lib/agent/api';
import {
  cloneAgentProfile,
  cloneModelRef,
  modelRefFromOpenCodeModel,
  normalizeStoredProfile,
  readStoredTabProfiles,
  sameModelRef,
  type AgentProfile,
} from './helpers';
import { DRAFT_SESSION_KEY, TAB_PROFILES_STORAGE_KEY } from './viewHelpers';

export function useSessionProfiles(options: {
  activeSessionId: string | null;
  activeSession: AgentSession | undefined;
  selectedAgent: string;
  defaultModel: OpenCodeModel | null;
}) {
  const { activeSessionId, activeSession, selectedAgent, defaultModel } = options;
  const [sessionProfiles, setSessionProfiles] = useState<Record<string, AgentProfile>>(
    readStoredTabProfiles
  );
  const profileApplyChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingNewSessionProfileRef = useRef<AgentProfile | null>(null);

  const activeProfileKey = activeSessionId ?? DRAFT_SESSION_KEY;

  const activeProfile = useMemo<AgentProfile>(() => {
    const stored = sessionProfiles[activeProfileKey];
    const fallbackAgent = selectedAgent || 'build';
    if (activeSession) {
      return {
        agent: activeSession.agent || stored?.agent || fallbackAgent,
        model:
          cloneModelRef(activeSession.model) ??
          stored?.model ??
          modelRefFromOpenCodeModel(defaultModel),
      };
    }
    return (
      stored ?? {
        agent: fallbackAgent,
        model: modelRefFromOpenCodeModel(defaultModel),
      }
    );
  }, [activeSession, activeProfileKey, sessionProfiles, selectedAgent, defaultModel]);

  const activeModel =
    cloneModelRef(activeProfile.model) ??
    cloneModelRef(activeSession?.model) ??
    modelRefFromOpenCodeModel(defaultModel);

  useEffect(() => {
    const key = activeSessionId ?? DRAFT_SESSION_KEY;
    setSessionProfiles((current) => {
      if (!activeSessionId) {
        if (current[key]) return current;
        const pending = pendingNewSessionProfileRef.current;
        if (pending) {
          return { ...current, [key]: cloneAgentProfile(pending) };
        }
        return current;
      }
      const existing = current[key];
      const nextAgent = activeSession?.agent || existing?.agent || selectedAgent || 'build';
      const nextModel =
        cloneModelRef(activeSession?.model) ??
        existing?.model ??
        modelRefFromOpenCodeModel(defaultModel);
      if (
        existing &&
        existing.agent === nextAgent &&
        sameModelRef(existing.model, nextModel)
      ) {
        return current;
      }
      return {
        ...current,
        [key]: { agent: nextAgent, model: cloneModelRef(nextModel) },
      };
    });
  }, [activeSessionId, activeSession, selectedAgent, defaultModel]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const persistable: Record<string, AgentProfile> = {};
      for (const [sessionId, profile] of Object.entries(sessionProfiles)) {
        if (sessionId === DRAFT_SESSION_KEY) continue;
        persistable[sessionId] = cloneAgentProfile(profile);
      }
      window.localStorage.setItem(TAB_PROFILES_STORAGE_KEY, JSON.stringify(persistable));
    } catch {
      return;
    }
  }, [sessionProfiles]);

  function seedProfileForCreatedSession(sessionId: string, profile: AgentProfile) {
    setSessionProfiles((current) => ({
      ...current,
      [sessionId]: cloneAgentProfile(profile),
    }));
  }

  async function applyProfileNow(profile: AgentProfile, expectedSessionId: string | null) {
    let state = agentStore.getState();
    if (expectedSessionId && state.activeSessionId !== expectedSessionId) return;
    const targetAgent = profile.agent || 'build';
    if (!expectedSessionId) {
      if (state.selectedAgent !== targetAgent) await setSelectedAgent(targetAgent);
      return;
    }
    const session = state.sessions.find((item) => item.id === expectedSessionId);
    if (state.status.state === 'ready') {
      if (session?.agent !== targetAgent || state.selectedAgent !== targetAgent) {
        await setSelectedAgent(targetAgent);
        if (agentStore.getState().selectedAgent !== targetAgent) return;
      }
    } else if (state.selectedAgent !== targetAgent) {
      await setSelectedAgent(targetAgent);
    }
    const model = cloneModelRef(profile.model);
    if (!model) return;
    state = agentStore.getState();
    if (state.activeSessionId !== expectedSessionId || state.status.state !== 'ready') return;
    const latestSession = state.sessions.find((item) => item.id === expectedSessionId);
    if (!sameModelRef(latestSession?.model, model)) {
      await setSelectedModel(model);
    }
  }

  function applyProfileToSession(profile: AgentProfile): Promise<void> {
    const expectedSessionId = agentStore.getState().activeSessionId;
    const run = profileApplyChainRef.current.then(() =>
      applyProfileNow(profile, expectedSessionId)
    );
    profileApplyChainRef.current = run.catch(() => {});
    return run;
  }

  async function updateActiveProfile(update: Partial<AgentProfile>) {
    const nextProfile: AgentProfile = {
      agent: update.agent !== undefined ? update.agent : activeProfile.agent,
      model:
        update.model !== undefined
          ? cloneModelRef(update.model)
          : cloneModelRef(activeProfile.model),
    };
    setSessionProfiles((current) => ({
      ...current,
      [activeProfileKey]: nextProfile,
    }));
    await applyProfileToSession(nextProfile);
  }

  async function createSessionForProfile(profile: AgentProfile) {
    const model = cloneModelRef(profile.model);
    pendingNewSessionProfileRef.current = cloneAgentProfile(profile);
    const created = await createSession(profile.agent, model ? { model } : {});
    if (created?.id) {
      pendingNewSessionProfileRef.current = null;
      seedProfileForCreatedSession(created.id, profile);
    } else {
      pendingNewSessionProfileRef.current = null;
    }
    return created;
  }

  return {
    sessionProfiles,
    setSessionProfiles,
    activeProfileKey,
    activeProfile,
    activeModel,
    applyProfileToSession,
    updateActiveProfile,
    createSessionForProfile,
  };
}
