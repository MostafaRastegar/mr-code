const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR = /[A-Za-z\u00C0-\u02AF\u0370-\u058F]/;

export type TextDirection = 'rtl' | 'ltr';

export function isRtlText(text: string): boolean {
  if (!text) return false;
  for (const character of text) {
    if (RTL_CHAR.test(character)) return true;
    if (LTR_CHAR.test(character)) return false;
  }
  return false;
}

export function getTextDirection(text: string): TextDirection {
  return isRtlText(text) ? 'rtl' : 'ltr';
}

export function textLang(text: string): string | undefined {
  return isRtlText(text) ? 'fa' : undefined;
}
