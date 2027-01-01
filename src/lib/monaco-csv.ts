import type * as monaco from 'monaco-editor';

const CSV_TOKENIZER: monaco.languages.IMonarchLanguage = {
  defaultToken: 'csv.text',
  ignoreCase: false,
  tokenizer: {
    root: [[/^.*$/, { token: 'csv.header', next: 'body' }]],
    body: [
      [/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?=\s*(?:[,;\t]|$))/, 'csv.number'],
      [/"([^"]|"")*"/, 'csv.string'],
      [/[,;\t]/, 'csv.delimiter'],
      [/(?:[^,"\t;\r\n]|"")+/, 'csv.text'],
    ],
  },
};

export function registerCsvLanguageSupport(monacoInstance: typeof monaco): void {
  if (monacoInstance.languages.getLanguages().some((language) => language.id === 'csv')) {
    return;
  }
  monacoInstance.languages.register({
    id: 'csv',
    extensions: ['.csv', '.tsv'],
    aliases: ['CSV', 'TSV', 'Comma Separated Values', 'Tab Separated Values'],
    mimetypes: ['text/csv', 'text/tab-separated-values'],
  });
  monacoInstance.languages.setMonarchTokensProvider('csv', CSV_TOKENIZER);
  monacoInstance.languages.setLanguageConfiguration('csv', {
    comments: { lineComment: '#' },
    brackets: [],
    autoClosingPairs: [{ open: '"', close: '"' }],
  });
}
