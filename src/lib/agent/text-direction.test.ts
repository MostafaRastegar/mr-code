import { describe, expect, it } from 'vitest';
import { getTextDirection, isRtlText, textLang } from './text-direction';

describe('agent text direction', () => {
  it('detects Persian and Arabic text as RTL', () => {
    expect(isRtlText('سلام، حالت چطوره؟')).toBe(true);
    expect(isRtlText('مرحبا بالعالم')).toBe(true);
    expect(getTextDirection('این یک پیام آزمایشی است')).toBe('rtl');
    expect(textLang('سلام')).toBe('fa');
  });

  it('keeps English and code text LTR', () => {
    expect(isRtlText('Hello world')).toBe(false);
    expect(isRtlText('const value = 42;')).toBe(false);
    expect(getTextDirection('')).toBe('ltr');
    expect(getTextDirection('12345')).toBe('ltr');
    expect(textLang('hello')).toBeUndefined();
  });

  it('uses the first strong character in mixed content', () => {
    expect(getTextDirection('  سلام hello')).toBe('rtl');
    expect(getTextDirection('  hello سلام')).toBe('ltr');
    expect(getTextDirection('«سلام»')).toBe('rtl');
    expect(getTextDirection('(hello) سلام')).toBe('ltr');
  });
});
