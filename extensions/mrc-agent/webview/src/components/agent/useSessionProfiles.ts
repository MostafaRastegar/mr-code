import { useEffect, useMemo, useRef, useState } from 'react';
import { agentStore, type AgentSession } from '../../stores/agent';
import {
  createSession,
  setSelectedAgent,
  setSelectedModel,
} from '../../lib/agent/controller';
import type { AgentModelRef, OpenCodeAgent, OpenCodeModel } from '../../lib/agent/api';
import { request } from '../../vscode';
import { applyHostSettings, settingsStore, type AgentModelMap } from '../../lib/settings-store';
import {
  cloneAgentProfile,
  cloneModelRef,
  modelRefFromOpenCodeModel,
  readStoredTabProfiles,
  sameModelRef,
  type AgentProfile,
} from './helpers';
import { resolveAgentModelForAgent } from './agentProfiles';
import { DRAFT_SESSION_KEY, TAB_PROFILES_STORAGE_KEY } from './viewHelpers';

export function useSessionProfiles(options: {
  activeSessionId: string | null;
  activeSession: AgentSession | undefined;
  selectedAgent: string;
  defaultModel: OpenCodeModel | null;
  agents: OpenCodeAgent[];
  isolateAgentProfiles: boolean;
  agentProfiles: AgentModelMap;
}) {
  const {
    activeSessionId,
    activeSession,
    selectedAgent,
    defaultModel,
    agents,
    isolateAgentProfiles,
    agentProfiles,
  } = options;
  const [sessionProfiles, setSessionProfiles] = useState<Record<string, AgentProfile>>(
    readStoredTabProfiles
  );
  const profileApplyChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingNewSessionProfileRef = useRef<AgentProfile | null>(null);

  const activeProfileKey = activeSessionId ?? DRAFT_SESSION_KEY;

  function modelForAgent(agentId: string): AgentModelRef | null {
    return resolveAgentModelForAgent({
      agentId,
      profiles: agentProfiles,
      agents,
      defaultModel,
    });
  }

  const activeProfile = useMemo<AgentProfile>(() => {
    const stored = sessionProfiles[activeProfileKey];
    const fallbackAgent = selectedAgent || 'build';
    let agentId: string;
    let sessionModel: AgentModelRef | null;
    if (activeSession) {
      agentId = activeSession.agent || stored?.agent || fallbackAgent;
      sessionModel =
        cloneModelRef(activeSession.model) ??
        stored?.model ??
        modelRefFromOpenCodeModel(defaultModel);
    } else {
      agentId = stored?.agent ?? fallbackAgent;
      sessionModel = stored?.model ?? modelRefFromOpenCodeModel(defaultModel);
    }
    let model: AgentModelRef | null;
    if (!isolateAgentProfiles) {
      model = sessionModel;
    } else {
      model =
        cloneModelRef(agentProfiles[agentId]) ??
        cloneModelRef(sessionModel) ??
        resolveAgentModelForAgent({ agentId, profiles: {}, agents, defaultModel });
    }
    return { agent: agentId, model };
  }, [
    activeSession,
    activeProfileKey,
    sessionProfiles,
    selectedAgent,
    defaultModel,
    isolateAgentProfiles,
    agentProfiles,
    agents,
  ]);

  const activeModel = isolateAgentProfiles
    ? cloneModelRef(activeProfile.model) ?? modelRefFromOpenCodeModel(defaultModel)
    : cloneModelRef(activeProfile.model) ??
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

  function rememberAgentModel(agentId: string, model: AgentModelRef | null | undefined): void {
    if (!isolateAgentProfiles) return;
    const normalized = cloneModelRef(model);
    if (!normalized) return;
    const previous = settingsStore.getState().agent.agentProfiles;
    if (sameModelRef(previous[agentId], normalized)) return;
    applyHostSettings({ agentProfiles: { ...previous, [agentId]: normalized } });
    void request<Record<string, unknown>>('host_update_agent_profiles', {
      profiles: {
        [agentId]: {
          providerID: normalized.providerID,
          id: normalized.id,
          ...(normalized.variant ? { variant: normalized.variant } : {}),
        },
      },
    })
      .then((response) => {
        if (!response || typeof response !== 'object') return;
        const nextProfiles = (response as { agentProfiles?: unknown }).agentProfiles;
        if (nextProfiles !== undefined) applyHostSettings({ agentProfiles: nextProfiles });
      })
      .catch(() => {
        applyHostSettings({ agentProfiles: previous });
      });
  }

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
    const currentAgent = activeProfile.agent;
    const nextAgent = update.agent !== undefined ? update.agent : currentAgent;
    let nextModel: AgentModelRef | null;
    if (update.model !== undefined) {
      nextModel = cloneModelRef(update.model);
      rememberAgentModel(currentAgent, nextModel);
    } else if (isolateAgentProfiles && nextAgent !== currentAgent) {
      if (activeProfile.model) rememberAgentModel(currentAgent, activeProfile.model);
      nextModel = modelForAgent(nextAgent);
    } else {
      nextModel = cloneModelRef(activeProfile.model);
    }
    const nextProfile: AgentProfile = {
      agent: nextAgent,
      model: nextModel,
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
    rememberAgentModel,
  };
}
