import test from 'node:test';
import assert from 'node:assert/strict';
import {
  composerDraftsStorageKey,
  readComposerDraft,
  removeComposerDraft,
  writeComposerDraft,
  type ComposerDraft,
} from '../webview/src/components/agent/composerDrafts';

function setupStorage() {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key) : null),
    setItem: (key: string, value: string) => store.set(key, String(value)),
    removeItem: (key: string) => store.delete(key),
  };
  return store;
}

const draft = (text: string): ComposerDraft => ({
  text,
  shellMode: false,
  attachFiles: [{ uri: 'file:///workspace/a.ts', name: 'a.ts' }],
  attachAgents: ['general'],
  attachSkills: [{ id: 'setup', name: 'setup', description: 'Setup', path: '/tmp/setup' }],
});

test('composer drafts are scoped by workspace and session', () => {
  const store = setupStorage();
  writeComposerDraft('/workspace/a', 's1', draft('hello'));
  writeComposerDraft('/workspace/a', 's2', draft('second'));
  writeComposerDraft('/workspace/b', 's1', draft('other workspace'));

  assert.equal(readComposerDraft('/workspace/a', 's1')?.text, 'hello');
  assert.equal(readComposerDraft('/workspace/a', 's2')?.text, 'second');
  assert.equal(readComposerDraft('/workspace/b', 's1')?.text, 'other workspace');
  assert.equal(readComposerDraft('/workspace/a', 'missing'), null);
  assert.equal(composerDraftsStorageKey('/workspace/a/'), 'forge-agent-composer-drafts:/workspace/a');
  assert.equal(store.size, 2);
});

test('writing an empty draft removes only that session entry', () => {
  setupStorage();
  writeComposerDraft('/workspace', 's1', draft('keep'));
  writeComposerDraft('/workspace', 's2', draft('remove'));
  writeComposerDraft('/workspace', 's2', {
    text: '',
    shellMode: false,
    attachFiles: [],
    attachAgents: [],
    attachSkills: [],
  });
  assert.equal(readComposerDraft('/workspace', 's2'), null);
  assert.equal(readComposerDraft('/workspace', 's1')?.text, 'keep');

  removeComposerDraft('/workspace', 's1');
  assert.equal(readComposerDraft('/workspace', 's1'), null);
});

test('malformed stored drafts are ignored safely', () => {
  const store = setupStorage();
  store.set(composerDraftsStorageKey(null), 'not-json');
  assert.equal(readComposerDraft(null, 's1'), null);
  store.set(
    composerDraftsStorageKey(null),
    JSON.stringify({ s1: { text: 42, attachFiles: 'bad', attachAgents: [1, 'general'] } })
  );
  const normalized = readComposerDraft(null, 's1');
  assert.equal(normalized?.text, '');
  assert.equal(normalized?.attachAgents.length, 1);
});
