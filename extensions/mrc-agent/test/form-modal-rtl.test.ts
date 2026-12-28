import test from 'node:test';
import assert from 'node:assert/strict';
import { getTextDirection, textLang } from '../webview/src/lib/agent/text-direction';

test('form modal title resolves direction from form.title with LTR fallback', () => {
  assert.equal(getTextDirection('سؤال: کدام پایگاه داده؟'), 'rtl');
  assert.equal(textLang('سؤال: کدام پایگاه داده؟'), 'fa');
  assert.equal(getTextDirection('OpenCode needs input'), 'ltr');
  assert.equal(textLang('OpenCode needs input'), undefined);
  assert.equal(getTextDirection(''), 'ltr');
});

test('form field labels resolve direction with key fallback', () => {
  assert.equal(getTextDirection('نام پایگاه داده'), 'rtl');
  assert.equal(textLang('نام پایگاه داده'), 'fa');
  assert.equal(getTextDirection('database_name'), 'ltr');
  assert.equal(textLang('database_name'), undefined);
});

test('form descriptions and option labels resolve their own direction', () => {
  assert.equal(getTextDirection('پایگاه داده مورد نظر را انتخاب کنید'), 'rtl');
  assert.equal(getTextDirection('PostgreSQL'), 'ltr');
  assert.equal(getTextDirection('پاسخ سفارشی'), 'rtl');
  assert.equal(getTextDirection('Custom answer'), 'ltr');
});

test('form error banner text resolves direction', () => {
  assert.equal(getTextDirection('نام پایگاه داده الزامی است'), 'rtl');
  assert.equal(getTextDirection('database_name is required'), 'ltr');
});

test('custom answer input values resolve direction per typed text', () => {
  assert.equal(getTextDirection('سلام دنیا'), 'rtl');
  assert.equal(getTextDirection('SELECT * FROM users;'), 'ltr');
});
