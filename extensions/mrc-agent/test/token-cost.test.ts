import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTokenCost,
  deriveSessionCost,
  formatCost,
  getMessageCost,
  getMessageTokenUsage,
  getModelPricing,
} from '../webview/src/components/agent/projections';

const models = [
  {
    id: 'deepseek-v4.1-flash',
    modelID: 'deepseek-v4.1-flash',
    providerID: 'opencode-go',
    cost: [{ input: 0.15, output: 0.6, cache: { read: 0.003, write: 0 } }],
  },
];

test('extracts array model pricing from OpenCode model catalog', () => {
  assert.deepEqual(getModelPricing(models[0]), {
    input: 0.15,
    output: 0.6,
    cacheRead: 0.003,
    cacheWrite: 0,
  });
});

test('computes cost from tokens when OpenCode message cost is zero', () => {
  const message = {
    id: 'm1',
    type: 'assistant',
    model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
    cost: 0,
    tokens: {
      input: 100_000,
      output: 10_000,
      reasoning: 5_000,
      cache: { read: 1_000_000, write: 0 },
    },
  };
  const usage = getMessageTokenUsage(message);
  assert.ok(usage);
  const cost = getMessageCost(message, models);
  assert.ok(cost !== null);
  assert.ok(Math.abs(cost - 0.027) < 1e-9);
});

test('prefers explicit positive message cost over estimated cost', () => {
  const message = {
    id: 'm2',
    type: 'assistant',
    model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
    cost: 0.5,
    tokens: { input: 1000, output: 1000, reasoning: 0, cache: {} },
  };
  assert.equal(getMessageCost(message, models), 0.5);
});

test('derives session cost from messages or session token fallback', () => {
  const messages = [
    {
      id: 'm3',
      type: 'assistant',
      model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
      cost: 0,
      tokens: { input: 1_000_000, output: 0, reasoning: 0, cache: {} },
    },
  ];
  const fromMessages = deriveSessionCost(messages, models, null);
  assert.ok(fromMessages !== null && Math.abs(fromMessages - 0.15) < 1e-9);

  const fallback = deriveSessionCost(
    [],
    models,
    {
      id: 's1',
      cost: 0,
      model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
      tokens: { input: 0, output: 1_000_000, reasoning: 0, cache: {} },
    }
  );
  assert.ok(fallback !== null && Math.abs(fallback - 0.6) < 1e-9);
});

test('formats zero and small costs', () => {
  assert.equal(formatCost(0), '$0.0000');
  assert.equal(formatCost(null), '—');
  assert.equal(formatCost(0.00005), '<$0.0001');
  assert.ok(formatCost(0.0123).startsWith('$'));
});
