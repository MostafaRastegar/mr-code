import test from 'node:test';
import assert from 'node:assert/strict';
import { insertWorkflowCommandText } from '../webview/src/components/agent/helpers';

test('inserts a workflow command at the end of the composer', () => {
  assert.deepEqual(insertWorkflowCommandText('', 'mrc-debug'), {
    text: '/mrc-debug ',
    cursor: '/mrc-debug '.length,
  });
  assert.deepEqual(insertWorkflowCommandText('check this', 'mrc-debug'), {
    text: 'check this /mrc-debug ',
    cursor: 'check this /mrc-debug '.length,
  });
});

test('inserts a workflow command at the cursor without gluing to previous text', () => {
  const result = insertWorkflowCommandText('alpha beta', 'mrc-deep-plan', 5, 5);
  assert.equal(result.text, 'alpha /mrc-deep-plan beta');
  assert.equal(result.cursor, 'alpha /mrc-deep-plan'.length);
});
