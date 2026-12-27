import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAgentAccent, resolveAgentColor } from '../webview/src/components/agent/agentColor';

test('accepts declared agent color formats', () => {
  assert.equal(resolveAgentColor('#22c55e'), '#22c55e');
  assert.equal(resolveAgentColor(' #abc '), '#abc');
  assert.equal(resolveAgentColor('#11223344'), '#11223344');
  assert.equal(resolveAgentColor('rgb(34, 197, 94)'), 'rgb(34, 197, 94)');
  assert.equal(resolveAgentColor('hsl(142 71% 45%)'), 'hsl(142 71% 45%)');
  assert.equal(resolveAgentColor('violet'), 'violet');
});

test('rejects missing or invalid agent colors', () => {
  assert.equal(resolveAgentColor(undefined), null);
  assert.equal(resolveAgentColor(null), null);
  assert.equal(resolveAgentColor(''), null);
  assert.equal(resolveAgentColor('not a color'), null);
  assert.equal(resolveAgentColor('url(javascript:alert(1))'), null);
  assert.equal(resolveAgentColor('#12'), null);
});

test('uses the declared agent color before the OpenCode palette', () => {
  const agents = [
    { id: 'build', mode: 'primary' },
    { id: 'plan', mode: 'primary', color: '#ff8800' },
  ];
  assert.equal(resolveAgentAccent('plan', agents, 'dark'), '#ff8800');
  assert.equal(resolveAgentAccent('plan', agents, 'light'), '#ff8800');
});

test('falls back to the OpenCode categorical palette by visible agent order', () => {
  const agents = [
    { id: 'build', mode: 'primary' },
    { id: 'hidden-agent', hidden: true },
    { id: 'general', mode: 'subagent' },
    { id: 'plan', mode: 'primary' },
  ];
  assert.equal(resolveAgentAccent('build', agents, 'dark'), '#7699fe');
  assert.equal(resolveAgentAccent('general', agents, 'dark'), '#a383e2');
  assert.equal(resolveAgentAccent('plan', agents, 'dark'), '#9ee77a');
  assert.equal(resolveAgentAccent('build', agents, 'light'), '#6e7380');
  assert.equal(resolveAgentAccent('general', agents, 'light'), '#74707c');
  assert.equal(resolveAgentAccent('plan', agents, 'light'), '#6d7e6d');
  assert.equal(resolveAgentAccent('missing', agents, 'dark'), '#7699fe');
  assert.equal(resolveAgentAccent('build', [], 'dark'), '#7699fe');
});

test('resolves OpenCode theme color tokens', () => {
  const agents = [{ id: 'plan', mode: 'primary', color: 'success' }];
  assert.equal(resolveAgentAccent('plan', agents, 'dark'), '#9ee77a');
  assert.equal(resolveAgentAccent('plan', agents, 'light'), '#6d7e6d');
});
