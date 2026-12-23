import { invoke } from './tauri';
import { requireMonaco } from './monaco-loader';
import { AVAILABLE_LANGUAGES } from './languages';

export interface ExtensionSnippet {
  extensionId: string;
  name: string;
  prefix: string[];
  body: string[];
  description?: string | null;
  scope: string[];
}

const SCOPE_ALIASES: Record<string, string[]> = {
  javascriptreact: ['javascript'],
  typescriptreact: ['typescript'],
  jsx: ['javascript'],
  tsx: ['typescript'],
};

let disposables: Array<{ dispose(): void }> = [];

function registerLanguageProviders(
  monaco: any,
  snippetsByLanguage: Map<string, ExtensionSnippet[]>
): void {
  for (const [language, snippets] of snippetsByLanguage) {
    const provider = monaco.languages.registerCompletionItemProvider(language, {
      provideCompletionItems(model: any, position: any) {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        return {
          suggestions: snippets.map((snippet) => ({
            label: snippet.prefix[0],
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: snippet.body.join('\n'),
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: snippet.name,
            documentation: snippet.description ?? undefined,
            filterText: snippet.prefix.join(' '),
            range,
          })),
        };
      },
    });
    disposables.push(provider);
  }
}

export async function reloadExtensionSnippets(): Promise<void> {
  for (const disposable of disposables) {
    disposable.dispose();
  }
  disposables = [];

  let snippets: ExtensionSnippet[] = [];
  try {
    snippets = await invoke<ExtensionSnippet[]>('get_extension_snippets');
  } catch (error) {
    console.error('[ExtensionSnippets] Failed to load extension snippets:', error);
    return;
  }
  if (!snippets || snippets.length === 0) return;

  const monaco = requireMonaco();
  const allLanguages = AVAILABLE_LANGUAGES.map((language) => language.id);
  const snippetsByLanguage = new Map<string, Map<string, ExtensionSnippet>>();

  for (const snippet of snippets) {
    const scopes = snippet.scope && snippet.scope.length > 0 ? snippet.scope : ['*'];
    for (const scope of scopes) {
      const languages =
        scope === '*'
          ? allLanguages
          : SCOPE_ALIASES[scope] ?? [scope];
      for (const language of languages) {
        if (!snippetsByLanguage.has(language)) {
          snippetsByLanguage.set(language, new Map());
        }
        const key = `${snippet.extensionId}:${snippet.name}`;
        snippetsByLanguage.get(language)!.set(key, snippet);
      }
    }
  }

  const resolved = new Map<string, ExtensionSnippet[]>();
  for (const [language, snippetsMap] of snippetsByLanguage) {
    resolved.set(language, Array.from(snippetsMap.values()));
  }

  registerLanguageProviders(monaco, resolved);
  console.log(`[ExtensionSnippets] Registered ${snippets.length} extension snippets`);
}

export async function initializeExtensionSnippets(): Promise<void> {
  await reloadExtensionSnippets();
}

export function disposeExtensionSnippets(): void {
  for (const disposable of disposables) {
    disposable.dispose();
  }
  disposables = [];
}
