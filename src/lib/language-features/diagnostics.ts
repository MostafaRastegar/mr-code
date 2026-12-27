import { listen } from '../tauri';

import { requireMonaco } from '../monaco-loader';
import { updateMonacoDiagnostics } from './monaco-conversions';
import * as languageFeaturesTransport from './transport';
import type { Diagnostic } from './types';

export class LanguageFeatureDiagnostics {
  private initializePromise: Promise<void> | null = null;
  private unlisteners: Array<() => void> = [];

  initialize(): Promise<void> {
    if (!this.initializePromise) {
      this.initializePromise = this.setup().catch((error) => {
        this.initializePromise = null;
        throw error;
      });
    }
    return this.initializePromise;
  }

  private async setup(): Promise<void> {
    const onDiagnosticsChanged = await listen<[string, Diagnostic[]]>(
      'diagnostics-changed',
      (event) => {
        const [uri, diagnostics] = event.payload;
        try {
          updateMonacoDiagnostics(uri, diagnostics);
        } catch (error) {
          console.warn('[LanguageFeatures] Failed to update diagnostics:', error);
        }
      }
    );
    this.unlisteners.push(onDiagnosticsChanged);

    const onDiagnosticsCleared = await listen<string>('diagnostics-cleared', () => {
      const monaco = requireMonaco();
      monaco.editor.getModels().forEach((model) => {
        monaco.editor.setModelMarkers(model, 'extension', []);
      });
    });
    this.unlisteners.push(onDiagnosticsCleared);

    try {
      const all = await languageFeaturesTransport.getAllDiagnostics();
      if (all && typeof all === 'object') {
        for (const [uri, diagnostics] of Object.entries(all)) {
          if (Array.isArray(diagnostics)) {
            try {
              updateMonacoDiagnostics(uri, diagnostics);
            } catch {}
          }
        }
      }
    } catch (error) {
      console.warn('[LanguageFeatures] Failed to sync diagnostics:', error);
    }
  }

  dispose(): void {
    for (const unlisten of this.unlisteners) {
      try {
        unlisten();
      } catch {
      }
    }
    this.unlisteners = [];
    this.initializePromise = null;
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
