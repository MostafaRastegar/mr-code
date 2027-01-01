import {
  getCurrentWindow,
  isTauriRuntime,
  listen,
  type UnlistenFn,
  invoke,
  open,
} from '../lib/tauri';
import { writable, derived, get } from '../lib/store';



import { setStatusBarItems, type StatusBarItemState } from './statusbar';
import { toastStore } from '../lib/error-handler';
import { showWindowPrompt } from './windowPrompt';
import { showQuickPick, updateQuickPick } from './quickPick';
import { showInputBox, updateInputBox } from './inputBox';
import { showStatusBarMessage, clearStatusBarMessage } from './statusBarMessage';
import { editorStore } from './editor';
import { workspaceStore } from './workspace';
import {
  TauriEventName,
  WindowEventName,
  dispatchWindowDetailEvent,
} from '../lib/contracts/events';
import { extensionCommands, sessionCommands } from '../lib/contracts/commands';
import { executeCommand } from '../lib/command-dispatcher';
import { openFileForEditor } from '../lib/file-open';
import { resolveLanguageForFile } from '../lib/language-resolver';
import { syncExtensionSettingsSources } from '../lib/extension-settings-registry';
import {
  registerOutputChannel,
  appendOutputChannel,
  clearOutputChannel,
  disposeOutputChannel,
  setOutputChannelVisibility,
} from './outputChannels';
import {
  updateWebviewView,
  removeWebviewView,
  updateWebviewPanel,
  removeWebviewPanel,
  dispatchWebviewViewMessage,
  dispatchWebviewPanelMessage,
} from './webviews';

export interface ExtensionInfo {
  id: string;
  name: string;
  version: string;
  publisher: string;
  description?: string;
  enabled: boolean;
  active: boolean;
  categories?: string[];
  dependencies?: string[];
  repository?: string | null;
  activation_events?: string[];
  commands?: string[];
  contributes?: any;
}

export interface SessionState {
  workspace_folders: string[];
  recent_projects: string[];
  active_extensions: ExtensionInfo[];
  installed_extensions: ExtensionInfo[];
  available_commands: string[];
  status_bar_items: StatusBarItemState[];
  context_keys: Record<string, unknown>;
  /** Backend session lifecycle: 'Uninitialized' | 'Initializing' | 'Ready' | 'ShuttingDown' | 'Shutdown' | 'Error' */
  lifecycle?: string;
}

// Session state store
export const sessionState = writable<SessionState>({
  workspace_folders: [],
  recent_projects: [],
  active_extensions: [],
  installed_extensions: [],
  available_commands: [],
  status_bar_items: [],
  context_keys: {},
});

// Loading state
export const sessionLoading = writable<boolean>(false);

// Error state
export const sessionError = writable<string | null>(null);

// Stored unlisten function for cleanup
let sessionUnlisten: UnlistenFn | null = null;

let workspaceRestoreAttempted = false;

function isBlankSessionWindow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (new URLSearchParams(window.location.search).get('blank') === '1') {
      return true;
    }
  } catch {
  }
  if (!isTauriRuntime()) return false;
  try {
    const label = getCurrentWindow().label;
    return Boolean(label && label !== 'main');
  } catch {
    return false;
  }
}

async function restoreWorkspaceFromState(state: SessionState): Promise<void> {
  if (workspaceRestoreAttempted) return;
  if (isBlankSessionWindow()) {
    workspaceRestoreAttempted = true;
    return;
  }
  if (get(workspaceStore).rootPath) {
    workspaceRestoreAttempted = true;
    return;
  }

  const folders = state.workspace_folders || [];
  if (folders.length === 0) return;
  workspaceRestoreAttempted = true;

  const recent = state.recent_projects || [];
  const target = recent.find((project) => folders.includes(project)) ?? folders[0];
  try {
    await workspaceStore.loadRootTree(target);
  } catch (error) {
    console.error('[Session] Failed to restore workspace:', error);
  }
}

// Initialize session and listen for events
export async function initializeSession() {
  try {
    sessionLoading.set(true);
    sessionError.set(null);

    // Clean up previous listener if any
    if (sessionUnlisten) {
      sessionUnlisten();
      sessionUnlisten = null;
    }

    // Attach the event listener before backend initialization so startup events are not lost.
    sessionUnlisten = await listen(TauriEventName.session, (event: any) => {
      const { type, data } = event.payload;

      console.log('[Session] Event received:', type, data);

      switch (type) {
        case 'StateChanged':
          // StateChanged replaces the ENTIRE session state. This is the primary
          // synchronization mechanism between backend and frontend. All derived
          // stores (installedExtensions, activeExtensions, etc.) will recompute.
          sessionState.set(data.state);
          syncExtensionSettingsSources(data.state?.installed_extensions);
          // CAUTION: This updates an external store (e.g., setStatusBarItems).
          // If this call throws, sessionState is already updated but the external
          // store is stale. No rollback mechanism exists. Consider wrapping in
          // try-catch to prevent partial state updates.
          setStatusBarItems(data.state.status_bar_items || []);
          void restoreWorkspaceFromState(data.state);
          console.log('[Session] State updated:', data.state);
          break;

        case 'ExtensionsChanged':
          sessionState.update((s) => ({
            ...s,
            installed_extensions: data.extensions,
          }));
          syncExtensionSettingsSources(data.extensions);
          refreshExtensionRuntimeContributions();
          console.log('[Session] Extensions list updated');
          break;

        case 'ExtensionDeleted':
          console.log('[Session] Extension deleted:', data.extension_id);
          refreshExtensionRuntimeContributions();
          // State will be updated via StateChanged event
          break;

        case 'ExtensionLoaded':
          // ExtensionLoaded is informational only. The actual state update happens
          // when the next StateChanged event arrives with the extension in
          // active_extensions. This event is used for logging/debugging.
          console.log('[Session] Extension loaded:', data.extension_id);
          refreshExtensionRuntimeContributions();
          break;

        case 'ExtensionUnloaded':
          console.log('[Session] Extension unloaded:', data.extension_id);
          break;

        case 'ExtensionInstalled':
          console.log('[Session] Extension installed:', data.extension_id);
          refreshExtensionRuntimeContributions();
          break;

        case 'CommandsChanged':
          sessionState.update((s) => ({
            ...s,
            available_commands: data.commands || [],
          }));
          console.log('[Session] Commands updated');
          break;

        case 'StatusBarItems':
          sessionState.update((s) => ({
            ...s,
            status_bar_items: data.items || [],
          }));
          // CAUTION: This updates an external store (e.g., setStatusBarItems).
          // If this call throws, sessionState is already updated but the external
          // store is stale. No rollback mechanism exists. Consider wrapping in
          // try-catch to prevent partial state updates.
          setStatusBarItems(data.items || []);
          console.log('[Session] Status bar items updated');
          break;

        case 'StatusBarMessageShown':
          showStatusBarMessage(data.id, data.text);
          break;

        case 'StatusBarMessageCleared':
          clearStatusBarMessage(data.id);
          break;

        case 'OutputChannelRegistered':
          registerOutputChannel(data.channel);
          break;

        case 'OutputChannelAppended':
          appendOutputChannel(data.channel, data.value ?? '');
          break;

        case 'OutputChannelCleared':
          clearOutputChannel(data.channel);
          break;

        case 'OutputChannelDisposed':
          disposeOutputChannel(data.channel);
          break;

        case 'OutputChannelVisibility':
          setOutputChannelVisibility(data.channel, !!data.visible);
          break;

        case 'TreeViewReveal':
          if (typeof window !== 'undefined') {
            dispatchWindowDetailEvent(WindowEventName.extensionTreeReveal, data);
          }
          break;

        case 'WebviewViewUpdated':
          if (data?.view_id && data?.state) {
            updateWebviewView(data.view_id, data.state);
          }
          break;

        case 'WebviewViewDisposed':
          if (data?.view_id) {
            removeWebviewView(data.view_id);
          }
          break;

        case 'WebviewViewMessage':
          if (data?.view_id) {
            dispatchWebviewViewMessage(data.view_id, data.message);
          }
          break;

        case 'WebviewPanelCreated':
        case 'WebviewPanelUpdated':
          if (data?.panel_id && data?.state) {
            updateWebviewPanel(data.panel_id, data.state);
          }
          break;

        case 'WebviewPanelDisposed':
          if (data?.panel_id) {
            removeWebviewPanel(data.panel_id);
          }
          break;

        case 'WebviewPanelMessage':
          if (data?.panel_id) {
            dispatchWebviewPanelMessage(data.panel_id, data.message);
          }
          break;

        case 'OpenSettings':
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(WindowEventName.openSettings));
          }
          break;

        case 'ConfigurationChanged':
          console.log('[Session] Configuration changed:', data.section, data.key);
          void import('../lib/settings-sync').then(({ refreshSettingsFromBackend }) =>
            refreshSettingsFromBackend()
          );
          break;

        case 'ContextChanged':
          sessionState.update((s) => ({
            ...s,
            context_keys: {
              ...(s.context_keys || {}),
              [data.key]: data.value,
            },
          }));
          break;

        case 'DocumentChanged': {
          const path = data.path as string;
          const applyContent = async (content: string) => {
            const open = editorStore.getState().openFiles.get(path);
            if (!open) return;
            if (open.content === content) return;
            const { getLoadedMonaco } = await import('../lib/monaco-loader');
            const { editorPathToUri } = await import('./editor');
            const monaco = getLoadedMonaco();
            if (monaco) {
              const model = monaco.editor.getModel(monaco.Uri.parse(editorPathToUri(path)));
              if (model && !model.isDisposed?.() && model.getValue() !== content) {
                model.setValue(content);
              }
            }
            editorStore.updateContent(path, content);
            if (data.is_dirty === false) {
              editorStore.markClean(path);
            } else {
              editorStore.markDirty(path);
            }
          };
          if (typeof data.content === 'string') {
            void applyContent(data.content);
          } else if (editorStore.getState().openFiles.has(path)) {
            void invoke<string>('read_file', { path })
              .then((content) => applyContent(content))
              .catch(() => {});
          }
          break;
        }

        case 'TextDocumentContentUpdated': {
          const uri = data.uri as string;
          const content = data.content as string;
          if (typeof uri !== 'string' || typeof content !== 'string') break;
          const open = editorStore.getState().openFiles.get(uri);
          if (open) {
            void (async () => {
              const { getLoadedMonaco } = await import('../lib/monaco-loader');
              const monaco = getLoadedMonaco();
              if (monaco) {
                const model = monaco.editor.getModel(monaco.Uri.parse(uri));
                if (model && !model.isDisposed?.() && model.getValue() !== content) {
                  model.setValue(content);
                }
              }
              editorStore.updateContent(uri, content);
            })();
          }
          break;
        }

        case 'EditorDecorations':
          if (typeof window !== 'undefined') {
            dispatchWindowDetailEvent(WindowEventName.editorDecorations, data);
          }
          break;

        case 'WindowMessage':
          {
            const level = (data.level || 'info') as 'info' | 'warning' | 'error';
            const actions = Array.isArray(data.actions) ? data.actions : [];
            const message = actions.length
              ? `${data.message} (Actions: ${actions.join(', ')})`
              : data.message;

            toastStore.show({
              type: level,
              message,
              duration: actions.length ? 0 : 4000,
            });

            console.log('[Session] Window message:', data.message, actions);
          }
          break;

        case 'WindowActionRequest':
          showWindowPrompt({
            id: data.id,
            level: (data.level || 'info') as 'info' | 'warning' | 'error',
            message: data.message,
            actions: data.actions || [],
            detail: typeof data.detail === 'string' ? data.detail : undefined,
            modal: !!data.modal,
          });
          break;

        case 'QuickPickRequest':
          showQuickPick(data);
          break;

        case 'QuickPickUpdated':
          if (data?.id && data?.state) updateQuickPick(data.id, data.state);
          break;

        case 'InputBoxRequest':
          showInputBox(data);
          break;

        case 'InputBoxUpdated':
          if (data?.id && data?.state) updateInputBox(data.id, data.state);
          break;

        case 'ProgressStarted':
          if (data?.id) {
            void import('./progress').then(({ startProgress }) =>
              startProgress({
                id: data.id,
                title: data.title ?? undefined,
                location: data.location,
                cancellable: Boolean(data.cancellable),
              })
            );
          }
          break;

        case 'ProgressUpdated':
          if (data?.id) {
            void import('./progress').then(({ updateProgress }) =>
              updateProgress(data.id, {
                message: data.message ?? undefined,
                increment: data.increment ?? undefined,
              })
            );
          }
          break;

        case 'ProgressEnded':
          if (data?.id) {
            void import('./progress').then(({ endProgress }) => endProgress(data.id));
          }
          break;

        case 'ExecuteCommandRequest':
          {
            (async () => {
              try {
                const result = await executeCommand(data.command, data.args || [], true);
                await invoke('window_execute_command_result', {
                  requestId: data.id,
                  result: { success: true, result: result === undefined ? null : result },
                });
              } catch (err: any) {
                await invoke('window_execute_command_result', {
                  requestId: data.id,
                  result: { success: false, error: err?.message || String(err) },
                });
              }
            })();
          }
          break;

        case 'WorkspaceFolderAdded':
          console.log('[Session] Workspace folder added:', data.path);
          break;

        case 'WorkspaceFolderRemoved':
          console.log('[Session] Workspace folder removed:', data.path);
          break;

        case 'ProviderRegistered':
          handleProviderRegistered(data);
          break;

        case 'ProviderUnregistered':
          if (data?.provider_id) {
            void import('../lib/language-features').then(({ languageFeaturesManager }) =>
              languageFeaturesManager.unregisterProvider(data.provider_id)
            );
          }
          break;

        case 'LanguageConfigurationChanged':
          handleLanguageConfigurationChanged(data);
          break;

        case 'DiagnosticsUpdated':
          {
            const rawDiagnostics = Array.isArray(data.diagnostics) ? data.diagnostics : [];
            const normalized = rawDiagnostics.map((diagnostic: any) => ({
              uri: data.uri,
              range: {
                start: {
                  line: diagnostic?.range?.start?.line ?? 0,
                  character: diagnostic?.range?.start?.character ?? 0,
                },
                end: {
                  line: diagnostic?.range?.end?.line ?? 0,
                  character: diagnostic?.range?.end?.character ?? 0,
                },
              },
              severity: (Number(diagnostic?.severity) || 0) + 1,
              code:
                diagnostic?.code === undefined || diagnostic?.code === null
                  ? undefined
                  : String(
                      typeof diagnostic.code === 'object' && 'value' in diagnostic.code
                        ? diagnostic.code.value
                        : diagnostic.code,
                    ),
              source: diagnostic?.source,
              message: diagnostic?.message ?? '',
              related_information: Array.isArray(diagnostic?.relatedInformation)
                ? diagnostic.relatedInformation.map((info: any) => ({
                    location: {
                      uri:
                        typeof info?.location?.uri === 'string'
                          ? info.location.uri
                          : info?.location?.uri?.toString?.() ?? data.uri,
                      range: info?.location?.range,
                    },
                    message: info?.message ?? '',
                  }))
                : undefined,
            }));
            void import('../lib/language-features/monaco-conversions')
              .then(({ updateMonacoDiagnostics }) => {
                try {
                  updateMonacoDiagnostics(data.uri, normalized);
                } catch (error) {
                  console.warn('[Session] Failed to apply diagnostics markers:', error);
                }
              })
              .catch(() => {});
            void import('../lib/language-features')
              .then(({ languageFeaturesManager }) =>
                languageFeaturesManager.publishDiagnostics(data.uri, normalized)
              )
              .catch((error) => {
                console.warn('[Session] Failed to publish diagnostics:', error);
              });
          }
          break;

        case 'DiagnosticsCleared':
          if (data.uri) {
            void import('../lib/language-features').then(({ languageFeaturesManager }) =>
              languageFeaturesManager.clearDiagnosticsForUri(data.uri)
            );
          }
          break;

        case 'OpenFolderDialog':
          handleOpenFolderDialog();
          break;

        case 'OpenFileDialog':
          handleOpenFileDialog();
          break;

        case 'OpenFolder':
          handleOpenFolder(data.uri);
          break;

        case 'OpenFile':
          void handleShowTextDocument(data.path, data.options);
          break;

        default:
          console.warn('[Session] Unknown event type:', type);
      }
    });

    // Initialize backend session
    await sessionCommands.initialize();

    // Load initial state
    const state = await sessionCommands.getState<SessionState>();
    sessionState.set(state);
    syncExtensionSettingsSources(state.installed_extensions);
    setStatusBarItems(state.status_bar_items || []);
    void restoreWorkspaceFromState(state);

    console.log('[Session] Initial state loaded:', state);

    /**
     * Session Event Handler
     *
     * Receives events from the Tauri backend (Rust) and updates frontend state.
     * Events are emitted via Tauri's event system, which preserves order within
     * a single emit thread but does NOT guarantee ordering across concurrent
     * emit() calls from different async tasks.
     *
     * EVENT ORDERING GUARANTEES:
     *   - StateChanged is the authoritative source of truth for full state.
     *     When received, it REPLACES the entire session state.
     *   - Specific events (ExtensionLoaded, CommandsChanged, etc.) are
     *     incremental updates that modify individual fields.
     *   - If StateChanged arrives AFTER a specific event, the StateChanged
     *     payload already includes the change (safe, no data loss).
     *   - If StateChanged arrives BEFORE a specific event, the specific
     *     event may apply a change that's already in the state (idempotent).
     *   - If events are lost (frontend disconnect/reconnect), state becomes
     *     stale until the next StateChanged event.
     *
     * STALE STATE SCENARIOS:
     *   1. Extension host crashes: backend state shows extensions as active,
     *      but they're actually dead. No event notifies frontend of crash.
     *      User sees: commands fail silently when targeting dead extensions.
     *
     *   2. Frontend disconnects/reconnects: events emitted during disconnect
     *      are lost. State from last StateChanged is used. If extensions
     *      were loaded/unloaded during disconnect, frontend is stale.
     *      Recovery: manually trigger a full state refresh on reconnect.
     *
     *   3. Partial event handling: if setStatusBarItems() throws after
     *      sessionState.update() succeeds, the session store and status bar
     *      store diverge. No rollback mechanism exists.
     *
     * CROSS-LAYER CONSISTENCY:
     *   Frontend state is a DERIVATIVE of backend state. It should never be
     *   treated as the source of truth. When in doubt, the backend state
     *   (accessible via sessionCommands.getState()) is authoritative.
     */

    console.log('[Session] Session initialized and listening for events');
    refreshExtensionRuntimeContributions();
    void import('../lib/settings-sync').then(({ refreshSettingsFromBackend }) =>
      refreshSettingsFromBackend()
    );
  } catch (error) {
    console.error('[Session] Failed to initialize:', error);
    sessionError.set(error instanceof Error ? error.message : String(error));
  } finally {
    sessionLoading.set(false);
  }
}

export function cleanupSession(): void {
  if (sessionUnlisten) {
    sessionUnlisten();
    sessionUnlisten = null;
  }
}

// Derived stores for convenience
export const installedExtensions = derived(sessionState, ($state) => $state.installed_extensions);

export const activeExtensions = derived(sessionState, ($state) => $state.active_extensions);

export const workspaceFolders = derived(sessionState, ($state) => $state.workspace_folders);

export const recentProjects = derived(sessionState, ($state) => $state.recent_projects || []);

export const availableCommands = derived(sessionState, ($state) => $state.available_commands);

// Extension operations
export async function loadExtension(id: string): Promise<void> {
  try {
    await sessionCommands.loadExtension(id);
    console.log('[Session] Extension load requested:', id);
  } catch (error) {
    console.error('[Session] Failed to load extension:', error);
    throw error;
  }
}

export async function unloadExtension(id: string): Promise<void> {
  try {
    await sessionCommands.unloadExtension(id);
    console.log('[Session] Extension unload requested:', id);
  } catch (error) {
    console.error('[Session] Failed to unload extension:', error);
    throw error;
  }
}

export async function deleteExtension(id: string): Promise<void> {
  try {
    await sessionCommands.deleteExtension(id);
    console.log('[Session] Extension delete requested:', id);
    // UI will auto-update via session events
  } catch (error) {
    console.error('[Session] Failed to delete extension:', error);
    throw error;
  }
}

// Workspace operations
export async function addWorkspaceFolder(path: string): Promise<void> {
  try {
    await sessionCommands.addWorkspaceFolder(path);
    console.log('[Session] Workspace folder add requested:', path);
  } catch (error) {
    console.error('[Session] Failed to add workspace folder:', error);
    throw error;
  }
}

export async function removeWorkspaceFolder(path: string): Promise<void> {
  try {
    await sessionCommands.removeWorkspaceFolder(path);
    console.log('[Session] Workspace folder remove requested:', path);
  } catch (error) {
    console.error('[Session] Failed to remove workspace folder:', error);
    throw error;
  }
}

export async function openWorkspaceFolder(path: string): Promise<void> {
  await addWorkspaceFolder(path);
  await workspaceStore.loadRootTree(path);
  void extensionCommands.triggerActivation('workspaceContains', '**/*').catch(() => {});
}

export async function removeRecentProject(path: string): Promise<void> {
  try {
    await sessionCommands.removeRecentProject(path);
    console.log('[Session] Recent project removed:', path);
  } catch (error) {
    console.error('[Session] Failed to remove recent project:', error);
    throw error;
  }
}

// Query functions
export async function refreshSessionState(): Promise<void> {
  try {
    const state = await sessionCommands.getState<SessionState>();
    sessionState.set(state);
    syncExtensionSettingsSources(state.installed_extensions);
    console.log('[Session] State refreshed');
  } catch (error) {
    console.error('[Session] Failed to refresh state:', error);
    throw error;
  }
}

async function handleProviderRegistered(data: any): Promise<void> {
  const {
    provider_type,
    provider_id,
    owner,
    selector: selectorData,
    trigger_characters,
    metadata,
  } = data;

  if (!provider_type || !provider_id || !selectorData) {
    console.warn('[Session] Incomplete provider registration data:', data);
    return;
  }

  const selector = normalizeSelector(selectorData);

  try {
    const { languageFeaturesManager } = await import('../lib/language-features');
    switch (provider_type) {
      case 'completion':
        await languageFeaturesManager.registerCompletionProvider(
          selector,
          provider_id,
          owner,
          trigger_characters || []
        );
        break;
      case 'hover':
        await languageFeaturesManager.registerHoverProvider(selector, provider_id, owner);
        break;
      case 'definition':
        await languageFeaturesManager.registerDefinitionProvider(selector, provider_id, owner);
        break;
      case 'references':
        await languageFeaturesManager.registerReferencesProvider(selector, provider_id, owner);
        break;
      case 'codeAction':
        await languageFeaturesManager.registerCodeActionsProvider(
          selector,
          provider_id,
          owner,
          metadata || undefined
        );
        break;
      case 'documentLink':
        await languageFeaturesManager.registerDocumentLinkProvider(selector, provider_id, owner);
        break;
      case 'inlayHints':
        await languageFeaturesManager.registerInlayHintsProvider(selector, provider_id, owner);
        break;
      case 'inlineValues':
        await languageFeaturesManager.registerInlineValuesProvider(selector, provider_id, owner);
        break;
      case 'documentSymbol':
        await languageFeaturesManager.registerDocumentSymbolsProvider(selector, provider_id, owner);
        break;
      case 'formatting':
        await languageFeaturesManager.registerDocumentFormattingProvider(
          selector,
          provider_id,
          owner
        );
        break;
      case 'rename':
        await languageFeaturesManager.registerRenameProvider(selector, provider_id, owner, false);
        break;
      case 'signatureHelp':
        await languageFeaturesManager.registerSignatureHelpProvider(
          selector,
          provider_id,
          owner,
          trigger_characters || []
        );
        break;
      case 'codeLens':
        await languageFeaturesManager.registerCodeLensProvider(selector, provider_id, owner);
        break;
      case 'documentHighlight':
        await languageFeaturesManager.registerDocumentHighlightProvider(
          selector,
          provider_id,
          owner
        );
        break;
      case 'linkedEditingRange':
        await languageFeaturesManager.registerLinkedEditingRangeProvider(
          selector,
          provider_id,
          owner
        );
        break;
      case 'foldingRange':
        await languageFeaturesManager.registerFoldingRangeProvider(selector, provider_id, owner);
        break;
      case 'selectionRange':
        await languageFeaturesManager.registerSelectionRangeProvider(selector, provider_id, owner);
        break;
      case 'color':
        await languageFeaturesManager.registerColorProvider(selector, provider_id, owner);
        break;
      case 'rangeFormatting':
        await languageFeaturesManager.registerRangeFormattingProvider(selector, provider_id, owner);
        break;
      case 'onTypeFormatting':
        await languageFeaturesManager.registerOnTypeFormattingProvider(
          selector,
          provider_id,
          owner,
          trigger_characters || []
        );
        break;
      case 'semanticTokens':
        await languageFeaturesManager.registerSemanticTokensProvider(
          selector,
          provider_id,
          owner,
          metadata?.tokenTypes
            ? { token_types: metadata.tokenTypes, token_modifiers: metadata.tokenModifiers || [] }
            : { token_types: [], token_modifiers: [] }
        );
        break;
      case 'rangeSemanticTokens':
        await languageFeaturesManager.registerRangeSemanticTokensProvider(
          selector,
          provider_id,
          owner,
          metadata?.tokenTypes
            ? { token_types: metadata.tokenTypes, token_modifiers: metadata.tokenModifiers || [] }
            : { token_types: [], token_modifiers: [] }
        );
        break;
      case 'workspaceSymbol':
        await languageFeaturesManager.registerWorkspaceSymbolsProvider(provider_id, owner);
        break;
      default:
        console.log('[Session] Unhandled provider type:', provider_type);
    }
  } catch (error) {
    console.error(`[Session] Failed to register ${provider_type} provider:`, error);
  }
}

function normalizeSelector(selectorData: any): {
  filters: Array<{ language?: string; scheme?: string; pattern?: string }>;
} {
  if (selectorData && typeof selectorData === 'object' && 'filters' in selectorData) {
    return selectorData;
  }
  if (Array.isArray(selectorData)) {
    return {
      filters: selectorData.map((item: any) => {
        if (typeof item === 'string') {
          return { language: item };
        }
        return {
          language: item.language,
          scheme: item.scheme,
          pattern: item.pattern,
        };
      }),
    };
  }
  if (typeof selectorData === 'string') {
    return { filters: [{ language: selectorData }] };
  }
  return { filters: [] };
}

async function handleLanguageConfigurationChanged(data: any): Promise<void> {
  const { language, configuration } = data;
  if (!language) return;

  try {
    const monacoModule = await import('monaco-editor');
    if (configuration.comments) {
      monacoModule.languages.setLanguageConfiguration(language, {
        comments: configuration.comments,
      });
    }
    if (configuration.brackets) {
      monacoModule.languages.setLanguageConfiguration(language, {
        brackets: configuration.brackets,
      });
    }
    if (configuration.wordPattern) {
      const pattern =
        typeof configuration.wordPattern === 'string'
          ? new RegExp(configuration.wordPattern)
          : configuration.wordPattern;
      monacoModule.languages.setLanguageConfiguration(language, { wordPattern: pattern });
    }
    if (configuration.indentationRules) {
      monacoModule.languages.setLanguageConfiguration(language, {
        indentationRules: configuration.indentationRules,
      });
    }
  } catch (error) {
    console.error(`[Session] Failed to set language configuration for ${language}:`, error);
  }
}

async function handleOpenFolderDialog(): Promise<void> {
  try {
    const selected = await open({
      directory: true,
      multiple: false,
      title: 'Open Folder',
    });

    if (selected && typeof selected === 'string') {
      const { setRemoteWorkspaceRoot } = await import('../lib/browser/remote');
      setRemoteWorkspaceRoot(null);
      await openWorkspaceFolder(selected);
    }
  } catch (error) {
    console.error('[Session] Failed to open folder dialog:', error);
  }
}

async function handleOpenFileDialog(): Promise<void> {
  try {
    const selected = await open({
      directory: false,
      multiple: false,
      title: 'Open File',
    });

    if (selected && typeof selected === 'string') {
      await openFileForEditor(selected);
    }
  } catch (error) {
    console.error('[Session] Failed to open file dialog:', error);
  }
}

function refreshExtensionRuntimeContributions(): void {
  void import('../lib/extension-snippets')
    .then(({ reloadExtensionSnippets }) => reloadExtensionSnippets())
    .catch(() => {});
  void import('../lib/extension-contributions')
    .then(({ invalidateExtensionContributions, initializeExtensionLanguages }) => {
      invalidateExtensionContributions();
      return initializeExtensionLanguages();
    })
    .catch(() => {});
}

async function handleShowTextDocument(path: string, options?: any): Promise<void> {
  try {
    const hasProvidedContent = typeof options?.content === 'string';
    if (!hasProvidedContent && !options?.languageId) {
      await openFileForEditor(path);
      if (options?.preserveFocus !== true) {
        workspaceStore.selectFile(path);
      }
      return;
    }
    const content = hasProvidedContent
      ? options.content
      : await invoke<string>('read_file', { path });
    let language =
      typeof options?.languageId === 'string' && options.languageId
        ? options.languageId
        : 'plaintext';
    if (!options?.languageId) {
      try {
        language = await invoke<string>('get_file_language', { path });
      } catch {
        language = 'plaintext';
      }
    }
    editorStore.openFile(path, content, resolveLanguageForFile(path, language));
    if (options?.preserveFocus !== true) {
      workspaceStore.selectFile(path);
    }
  } catch (error) {
    console.error('[Session] Failed to show text document:', error);
  }
}

async function handleOpenFolder(uri: string): Promise<void> {
  try {
    workspaceStore.setRootPath(uri);
    const tree = await invoke<any[]>('read_directory', { path: uri });
    workspaceStore.setFileTree(
      tree.map((node: any) => ({
        ...node,
        dirState: node.node_type === 'directory' ? 'Collapsed' : undefined,
      }))
    );
    void extensionCommands.triggerActivation('workspaceContains', '**/*').catch(() => {});
  } catch (error) {
    console.error('[Session] Failed to open folder:', error);
  }
}
