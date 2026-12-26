import test from 'node:test';
import assert from 'node:assert/strict';
import { stripJsonc, validateJsonc } from '../src/opencode/jsonc';

test('stripJsonc removes comments and trailing commas without touching strings', () => {
  const input = `{
    // comment
    "url": "https://example.com/a//b",
    "items": [1, 2,],
    /* block */
  }`;
  const parsed = JSON.parse(stripJsonc(input));
  assert.equal(parsed.url, 'https://example.com/a//b');
  assert.deepEqual(parsed.items, [1, 2]);
});

test('validateJsonc accepts empty and rejects malformed config', () => {
  assert.doesNotThrow(() => validateJsonc(''));
  assert.doesNotThrow(() => validateJsonc('{ "a": 1 }'));
  assert.throws(() => validateJsonc('{ invalid'), /Invalid OpenCode config/);
});
