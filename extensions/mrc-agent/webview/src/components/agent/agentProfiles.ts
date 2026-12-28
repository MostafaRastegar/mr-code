import type { AgentModelRef, OpenCodeAgent, OpenCodeModel } from '../../lib/agent/api';
import type { AgentModelMap } from '../../lib/settings-store';
import { cloneModelRef, modelRefFromOpenCodeModel } from './helpers';

export function resolveAgentModelForAgent(options: {
  agentId: string;
  profiles: AgentModelMap;
  agents: OpenCodeAgent[];
  defaultModel?: OpenCodeModel | null;
}): AgentModelRef | null {
  const profile = cloneModelRef(options.profiles[options.agentId]);
  if (profile) return profile;
  const agent = options.agents.find((item) => item.id === options.agentId);
  return (
    cloneModelRef(agent?.model) ?? modelRefFromOpenCodeModel(options.defaultModel)
  );
}

export function resolvePrimaryAgentPool(agents: OpenCodeAgent[]): OpenCodeAgent[] {
  const visible = agents.filter(
    (agent) => Boolean(agent && typeof agent.id === 'string' && agent.id && !agent.hidden)
  );
  const primary = visible.filter((agent) => agent.mode !== 'subagent');
  if (primary.length > 0) return primary;
  if (visible.length > 0) return visible;
  return [{ id: 'build', name: 'Build' }];
}

export function cycleAgentId(
  agents: OpenCodeAgent[],
  currentAgentId: string,
  direction: number
): string | null {
  const pool = resolvePrimaryAgentPool(agents);
  if (pool.length === 0) return null;
  const index = pool.findIndex((agent) => agent.id === currentAgentId);
  const step = direction >= 0 ? 1 : -1;
  if (index < 0) return step > 0 ? pool[0].id : pool[pool.length - 1].id;
  return pool[(index + step + pool.length) % pool.length].id;
}
