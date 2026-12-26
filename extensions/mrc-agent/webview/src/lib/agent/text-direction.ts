const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR = /[A-Za-z\u00C0-\u02AF\u0370-\u058F]/;
const CODE_BLOCK = /```[\s\S]*?```|`[^`]*`/g;

export type TextDirection = 'rtl' | 'ltr';

export function isRtlText(text: string): boolean {
  if (!text) return false;
  const naturalText = text.replace(CODE_BLOCK, ' ');
  let rtlCount = 0;
  let ltrCount = 0;
  for (const character of naturalText) {
    if (RTL_CHAR.test(character)) rtlCount += 1;
    else if (LTR_CHAR.test(character)) ltrCount += 1;
  }
  if (rtlCount === 0) return false;
  return rtlCount >= ltrCount;
}

export function getTextDirection(text: string): TextDirection {
  return isRtlText(text) ? 'rtl' : 'ltr';
}

export function textLang(text: string): string | undefined {
  return isRtlText(text) ? 'fa' : undefined;
}
