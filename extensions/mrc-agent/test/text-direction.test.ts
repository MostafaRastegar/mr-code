import test from 'node:test';
import assert from 'node:assert/strict';
import { getTextDirection, isRtlText, textLang } from '../webview/src/lib/agent/text-direction';

test('detects Persian text as RTL', () => {
  assert.equal(isRtlText('سلام دنیا'), true);
  assert.equal(getTextDirection('سلام دنیا'), 'rtl');
  assert.equal(textLang('سلام دنیا'), 'fa');
});

test('detects English and code as LTR', () => {
  assert.equal(getTextDirection('Hello world'), 'ltr');
  assert.equal(getTextDirection('```ts\nconst x = 1;\n```'), 'ltr');
  assert.equal(textLang('Hello'), undefined);
});

test('handles mixed Persian and English text by dominant language', () => {
  assert.equal(getTextDirection('API این یک پیام فارسی است'), 'rtl');
  assert.equal(getTextDirection('This is an English answer with سلام'), 'ltr');
});
