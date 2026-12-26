import type * as monaco from 'monaco-editor';
import { conf as typescriptConf, language as typescriptLanguage } from 'monaco-editor/esm/vs/basic-languages/typescript/typescript.js';
import { language as javascriptLanguage } from 'monaco-editor/esm/vs/basic-languages/javascript/javascript.js';
import * as tsMode from 'monaco-editor/esm/vs/language/typescript/tsMode.js';
import { createJsxLanguage } from './monaco-jsx-language';

function setupTypeScriptMode(
  monacoInstance: typeof monaco,
  modeId: string,
  defaults: any
): void {
  const client = new tsMode.WorkerManager(modeId, defaults);
  const worker = (...uris: string[]) => client.getLanguageServiceWorker(...uris);
  const libFiles = new tsMode.LibFiles(worker);
  const configuration = defaults.modeConfiguration ?? {};

  if (configuration.completionItems) {
    monacoInstance.languages.registerCompletionItemProvider(
      modeId,
      new tsMode.SuggestAdapter(worker)
    );
  }
  if (configuration.signatureHelp) {
    monacoInstance.languages.registerSignatureHelpProvider(
      modeId,
      new tsMode.SignatureHelpAdapter(worker)
    );
  }
  if (configuration.hovers) {
    monacoInstance.languages.registerHoverProvider(modeId, new tsMode.QuickInfoAdapter(worker));
  }
  if (configuration.documentHighlights) {
    monacoInstance.languages.registerDocumentHighlightProvider(
      modeId,
      new tsMode.DocumentHighlightAdapter(worker)
    );
  }
  if (configuration.definitions) {
    monacoInstance.languages.registerDefinitionProvider(
      modeId,
      new tsMode.DefinitionAdapter(libFiles, worker)
    );
  }
  if (configuration.references) {
    monacoInstance.languages.registerReferenceProvider(
      modeId,
      new tsMode.ReferenceAdapter(libFiles, worker)
    );
  }
  if (configuration.documentSymbols) {
    monacoInstance.languages.registerDocumentSymbolProvider(
      modeId,
      new tsMode.OutlineAdapter(worker)
    );
  }
  if (configuration.rename) {
    monacoInstance.languages.registerRenameProvider(
      modeId,
      new tsMode.RenameAdapter(libFiles, worker)
    );
  }
  if (configuration.documentRangeFormattingEdits) {
    monacoInstance.languages.registerDocumentRangeFormattingEditProvider(
      modeId,
      new tsMode.FormatAdapter(worker)
    );
  }
  if (configuration.onTypeFormattingEdits) {
    monacoInstance.languages.registerOnTypeFormattingEditProvider(
      modeId,
      new tsMode.FormatOnTypeAdapter(worker)
    );
  }
  if (configuration.codeActions) {
    monacoInstance.languages.registerCodeActionProvider(
      modeId,
      new tsMode.CodeActionAdaptor(worker)
    );
  }
  if (configuration.inlayHints) {
    monacoInstance.languages.registerInlayHintsProvider(
      modeId,
      new tsMode.InlayHintsAdapter(worker)
    );
  }
  if (configuration.diagnostics) {
    new tsMode.DiagnosticsAdapter(libFiles, defaults, modeId, worker);
  }
}

let registered = false;

export function registerReactLanguageSupport(monacoInstance: typeof monaco): void {
  if (registered) return;
  registered = true;

  const typescriptReactLanguage = createJsxLanguage(typescriptLanguage, '.tsx');
  const javascriptReactLanguage = createJsxLanguage(javascriptLanguage, '.jsx');

  monacoInstance.languages.register({
    id: 'typescriptreact',
    extensions: ['.tsx'],
    aliases: ['TypeScript React', 'tsx'],
    mimetypes: ['text/typescriptreact'],
  });
  monacoInstance.languages.register({
    id: 'javascriptreact',
    extensions: ['.jsx'],
    aliases: ['JavaScript React', 'jsx'],
    mimetypes: ['text/javascriptreact'],
  });

  monacoInstance.languages.setLanguageConfiguration('typescriptreact', typescriptConf);
  monacoInstance.languages.setLanguageConfiguration('javascriptreact', typescriptConf);
  monacoInstance.languages.setMonarchTokensProvider('typescriptreact', typescriptReactLanguage);
  monacoInstance.languages.setMonarchTokensProvider('javascriptreact', javascriptReactLanguage);

  setupTypeScriptMode(
    monacoInstance,
    'typescriptreact',
    monacoInstance.languages.typescript.typescriptDefaults
  );
  setupTypeScriptMode(
    monacoInstance,
    'javascriptreact',
    monacoInstance.languages.typescript.javascriptDefaults
  );
}
