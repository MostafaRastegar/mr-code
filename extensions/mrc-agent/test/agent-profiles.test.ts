import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cycleAgentId,
  resolveAgentModelForAgent,
  resolvePrimaryAgentPool,
} from '../webview/src/components/agent/agentProfiles';

const agents = [
  { id: 'build', name: 'Build', mode: 'primary' },
  { id: 'plan', name: 'Plan', mode: 'primary' },
  { id: 'explore', name: 'Explore', mode: 'subagent' },
  { id: 'secret', name: 'Secret', mode: 'primary', hidden: true },
];

const defaultModel = { id: 'default', providerID: 'prov', modelID: 'default' };

test('resolves stored, agent default and global default models', () => {
  assert.deepEqual(
    resolveAgentModelForAgent({
      agentId: 'plan',
      profiles: { plan: { providerID: '9router', id: 'planner', variant: 'low' } },
      agents,
      defaultModel,
    }),
    { providerID: '9router', id: 'planner', variant: 'low' }
  );
  assert.deepEqual(
    resolveAgentModelForAgent({
      agentId: 'build',
      profiles: {},
      agents: [{ id: 'build', model: { providerID: 'prov', id: 'builder' } }],
      defaultModel,
    }),
    { providerID: 'prov', id: 'builder' }
  );
  assert.deepEqual(
    resolveAgentModelForAgent({ agentId: 'build', profiles: {}, agents, defaultModel }),
    { providerID: 'prov', id: 'default' }
  );
});

test('cycles visible primary agents and wraps around', () => {
  assert.deepEqual(
    resolvePrimaryAgentPool(agents).map((agent) => agent.id),
    ['build', 'plan']
  );
  assert.equal(cycleAgentId(agents, 'build', 1), 'plan');
  assert.equal(cycleAgentId(agents, 'plan', 1), 'build');
  assert.equal(cycleAgentId(agents, 'build', -1), 'plan');
  assert.equal(cycleAgentId(agents, 'explore', 1), 'build');
  assert.equal(cycleAgentId([], 'build', 1), 'build');
});
