const JSX_OPEN_UPPER = /(<)([A-Z][\w$.:-]*)/;
const JSX_OPEN_LOWER = /(<)([a-z_$][\w$.:-]*)/;
const JSX_OPEN_UPPER_GUARDED = /(?<![\w$)\]])(<)([A-Z][\w$.:-]*)/;
const JSX_OPEN_LOWER_GUARDED = /(?<![\w$)\]])(<)([a-z_$][\w$.:-]*)/;
const JSX_FRAGMENT_OPEN = /(<>)/;
const JSX_FRAGMENT_OPEN_GUARDED = /(?<![\w$)\]])(<>)/;

function jsxStartRules(guarded: boolean) {
  return [
    guarded
      ? [JSX_OPEN_UPPER_GUARDED, ['delimiter', { token: 'type.identifier', next: '@jsxTag' }]]
      : [JSX_OPEN_UPPER, ['delimiter', { token: 'type.identifier', next: '@jsxTag' }]],
    guarded
      ? [JSX_OPEN_LOWER_GUARDED, ['delimiter', { token: 'tag', next: '@jsxTag' }]]
      : [JSX_OPEN_LOWER, ['delimiter', { token: 'tag', next: '@jsxTag' }]],
    guarded
      ? [JSX_FRAGMENT_OPEN_GUARDED, ['delimiter', { token: 'delimiter', next: '@jsxChildren' }]]
      : [JSX_FRAGMENT_OPEN, ['delimiter', { token: 'delimiter', next: '@jsxChildren' }]],
  ] as any[];
}

export function createJsxLanguage(base: any, tokenPostfix: string): any {
  const baseTokenizer = base.tokenizer;
  return {
    ...base,
    tokenPostfix,
    tokenizer: {
      ...baseTokenizer,
      root: [...jsxStartRules(true), ...baseTokenizer.root],
      jsxTag: [
        [/\s+/, ''],
        [/\/>/, { token: 'delimiter', next: '@pop' }],
        [/>/, { token: 'delimiter', switchTo: '@jsxChildren' }],
        [/=/, 'delimiter'],
        [/"(?:[^"\\]|\\.)*"/, 'attribute.value'],
        [/'(?:[^'\\]|\\.)*'/, 'attribute.value'],
        [/"/, 'attribute.value', '@jsxStringDouble'],
        [/'/, 'attribute.value', '@jsxStringSingle'],
        [/\{/, 'delimiter.bracket', '@jsxExpression'],
        [/[^\s=/>"'{}<]+/, 'attribute.name'],
      ],
      jsxChildren: [
        [/<\/([A-Za-z_$][\w$.:-]*)?\s*>/, { token: 'tag', next: '@pop' }],
        [/(<)([A-Z][\w$.:-]*)/, ['delimiter', { token: 'type.identifier', next: '@jsxTag' }]],
        [/(<)([a-z_$][\w$.:-]*)/, ['delimiter', { token: 'tag', next: '@jsxTag' }]],
        [/(<>)/, ['delimiter', { token: 'delimiter', next: '@jsxChildren' }]],
        [/\{/, 'delimiter.bracket', '@jsxExpression'],
        [/[^<{]+/, ''],
      ],
      jsxExpression: [
        ...jsxStartRules(true),
        [/\{/, 'delimiter.bracket', '@jsxExpression'],
        [/\}/, 'delimiter.bracket', '@pop'],
        { include: '@common' },
      ],
      jsxStringDouble: [
        [/[^\\"]+/, 'attribute.value'],
        [/\\./, 'string.escape'],
        [/"/, 'attribute.value', '@pop'],
      ],
      jsxStringSingle: [
        [/[^\\']+/, 'attribute.value'],
        [/\\./, 'string.escape'],
        [/'/, 'attribute.value', '@pop'],
      ],
    },
  };
}
