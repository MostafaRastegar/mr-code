import { listen } from '../tauri';

import { requireMonaco } from '../monaco-loader';
import { updateMonacoDiagnostics } from './monaco-conversions';
import * as languageFeaturesTransport from './transport';
import type { Diagnostic } from './types';

export class LanguageFeatureDiagnostics {
  async initialize() {
    await listen<[string, Diagnostic[]]>('diagnostics-changed', (event) => {
      const [uri, diagnostics] = event.payload;
      updateMonacoDiagnostics(uri, diagnostics);
    });

    await listen<string>('diagnostics-cleared', () => {
      const monaco = requireMonaco();
      monaco.editor.getModels().forEach((model) => {
        monaco.editor.setModelMarkers(model, 'extension', []);
      });
    });
  }

  async publishDiagnostics(uri: string, diagnostics: Diagnostic[]): Promise<void> {
    await languageFeaturesTransport.publishDiagnostics(uri, diagnostics);
  }

  async getDiagnostics(uri: string): Promise<Diagnostic[]> {
    return await languageFeaturesTransport.getDiagnostics(uri);
  }

  async clearDiagnostics(owner: string): Promise<void> {
    await languageFeaturesTransport.clearDiagnostics(owner);
  }
}
