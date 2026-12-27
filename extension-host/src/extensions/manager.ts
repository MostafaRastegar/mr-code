/**
 * Extension Manager
 *
 * Handles loading, activating, and deactivating extensions.
 * Supports VS Code-compatible lazy activation based on activation events.
 */

import * as path from 'path';
import * as fs from 'fs';
import { ExtensionHostBridge } from '../bridge';
import * as vscodeAPI from '../api/vscode';
import { PersistentMemento } from './storage';
import { ActivationEventManager, ParsedActivationEvent } from './activation';
import { SecretStorageImpl } from '../api/authentication';
import { ensureEsmVscodePackage, installVscodeEsmHook } from './vscodeEsm';

/**
 * STATE MACHINE: ExtensionLifecycle
 *
 * Tracks the lifecycle of an individual extension from registration through
 * activation to eventual deactivation or failure.
 *
 * State Diagram:
 *
 *   Registered ──────► Activating ──────► Active
 *       ▲                  │                │
 *       │                  │ (error)        │
 *       │                  ▼                ▼
 *   Inactive ◄────── Failed          Deactivating
 *       ▲                ▲                │
 *       │                │ (error)        │
 *       │                └────────────────┘
 *       │                                 │
 *       └─────────────────────────────────┘
 *
 * Transitions:
 *   Registered   -> Activating    (activateExtension() called)
 *   Activating   -> Active        (activate() resolved successfully)
 *   Activating   -> Failed        (activate() threw, dependency failed, or module load error)
 *   Active       -> Deactivating  (deactivateExtension() called)
 *   Deactivating -> Inactive      (deactivate() + dispose() completed)
 *   Deactivating -> Failed        (deactivate() or dispose() threw)
 *   Failed       -> Activating    (retry activation)
 *   Inactive     -> Activating    (re-activation after deactivation)
 *
 * Concurrency Invariant:
 *   Node.js is single-threaded, but `await` yields the event loop. The state
 *   field itself acts as the concurrency guard: we transition to 'Activating'
 *   SYNCHRONOUSLY (before any await), so a re-entrant call sees 'Activating'
 *   and returns early. This replaces the old `activating` Set + `isActive`
 *   boolean pattern which had a TOCTOU window between checking isActive and
 *   adding to the activating Set.
 *
 * Interruption Table:
 * ┌──────────────┬─────────────────────────────────────────────────────────────┐
 * │ State        │ What happens if extension host process crashes             │
 * ├──────────────┼─────────────────────────────────────────────────────────────┤
 * │ Registered   │ Safe. No resources allocated. Backend unaware of this      │
 * │              │ extension. On host restart, extension re-registers.        │
 * ├──────────────┼─────────────────────────────────────────────────────────────┤
 * │ Activating   │ DANGER: activate() may have partially executed. Resources  │
 * │              │ (event listeners, file handles) may be allocated but not   │
 * │              │ tracked in subscriptions[]. Backend IPC request will       │
 * │              │ timeout after 30s → backend marks extension as inactive.   │
 * │              │ Frontend shows extension as inactive. On host restart,     │
 * │              │ extension re-registers as Registered. Partial resources    │
 * │              │ from the crashed process are freed by OS process cleanup.  │
 * ├──────────────┼─────────────────────────────────────────────────────────────┤
 * │ Active       │ All subscriptions and registered commands are lost.        │
 * │              │ Backend still thinks extension is active (no notification).│
 * │              │ Frontend still shows extension as active (stale state).    │
 * │              │ User commands targeting this extension will fail silently. │
 * │              │ On host restart, extension re-activates from scratch.      │
 * │              │ Recovery: backend should detect host crash and mark all    │
 * │              │ extensions inactive, then re-activate after restart.       │
 * ├──────────────┼─────────────────────────────────────────────────────────────┤
 * │ Deactivating │ dispose() may have partially run. Some subscriptions freed,│
 * │              │ others leaked (freed by OS on process exit). Backend       │
 * │              │ unload IPC request will timeout → extension stays marked   │
 * │              │ active in backend. Status bar items from this extension    │
 * │              │ are NOT cleaned up. Frontend shows stale items.            │
 * ├──────────────┼─────────────────────────────────────────────────────────────┤
 * │ Inactive     │ Safe. No resources held. Backend should already know.      │
 * ├──────────────┼─────────────────────────────────────────────────────────────┤
 * │ Failed       │ Safe. No resources held. May need manual retry.            │
 * └──────────────┴─────────────────────────────────────────────────────────────┘
 *
 * Cross-Layer Impact:
 *   Backend (Rust): Tracks extension.active in SessionState. Updated only
 *     AFTER successful IPC response from extension host. If host crashes,
 *     backend state becomes stale until manually reconciled.
 *   Frontend (React): Receives SessionEvent::ExtensionLoaded/Unloaded.
 *     Shows whatever backend tells it. If backend is stale, frontend is stale.
 *   Recovery: On host restart, backend should call scan_extensions() +
 *     load_auto_start_extensions() which re-synchronizes all three layers.
 */
type ExtensionState = 'Registered' | 'Activating' | 'Active' | 'Deactivating' | 'Inactive' | 'Failed';

export function workspaceGlobToRegExp(pattern: string): RegExp {
  let regex = '^';
  let index = 0;
  while (index < pattern.length) {
    const character = pattern[index];
    if (character === '*') {
      if (pattern[index + 1] === '*') {
        index += 2;
        if (pattern[index] === '/') {
          regex += '(?:.*/)?';
          index += 1;
        } else {
          regex += '.*';
        }
      } else {
        regex += '[^/]*';
        index += 1;
      }
      continue;
    }
    if (character === '?') {
      regex += '[^/]';
      index += 1;
      continue;
    }
    regex += character.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    index += 1;
  }
  regex += '$';
  return new RegExp(regex);
}

export interface ExtensionManifest {
  name: string;
  displayName?: string;
  description?: string;
  version: string;
  publisher: string;
  main?: string;
  activationEvents?: string[];
  contributes?: {
    commands?: Array<{ command: string; title: string }>;
    languages?: any[];
    grammars?: any[];
    themes?: any[];
  };
  extensionDependencies?: string[];
  extensionPack?: string[];
  categories?: string[];
  repository?: string | { url?: string };
}

export interface LoadedExtension {
  id: string;
  manifest: ExtensionManifest;
  extensionPath: string;
  state: ExtensionState;
  context?: any;
  exports?: any;
}

export class ExtensionManager {
  private extensions = new Map<string, LoadedExtension>();
  private bridge: ExtensionHostBridge;
  private activationManager: ActivationEventManager;
  private startupComplete = false;
  private extensionsDir: string | null = null;
  private fingerprints = new Map<string, string>();
  private activationPromises = new Map<string, Promise<any>>();

  private log(message: string): void {
    console.error(message);
    void this.bridge
      .send('output-channel-append', {
        channel: 'Extension Host',
        value: `${new Date().toISOString()} ${message}\n`,
      })
      .catch(() => {});
  }

  constructor(bridge: ExtensionHostBridge) {
    this.bridge = bridge;
    this.activationManager = new ActivationEventManager();

    // Set up activation callback
    this.activationManager.setActivationCallback(async (extensionId, event) => {
      console.log(
        `[ExtensionManager] Activation requested for ${extensionId} due to ${event.type}${event.argument ? ':' + event.argument : ''}`
      );
      await this.activateExtension(extensionId);
    });

    // Initialize vscode API
    vscodeAPI.initializeAPI(bridge);

    // Inject vscode module into require cache
    // This allows extensions to do: const vscode = require('vscode')
    const Module = require('module');
    const originalRequire = Module.prototype.require;

    const vscodeModule = new Proxy(vscodeAPI, {
      get(target: any, prop: string | symbol) {
        if (prop === Symbol.unscopables) {
          return undefined;
        }
        const value = target[prop];
        if (value === undefined && typeof prop === 'string' && !prop.startsWith('_')) {
          console.warn(`[vscode API] Accessing undefined property: ${String(prop)}`);
        }
        return value;
      },
    });
    installVscodeEsmHook(vscodeModule);

    Module.prototype.require = function (id: string) {
      if (id === 'vscode') {
        return vscodeModule;
      }
      return originalRequire.apply(this, arguments);
    };
    const originalLoad = Module._load;
    Module._load = function (request: string, parent: unknown, isMain: boolean) {
      if (request === 'vscode') {
        return vscodeModule;
      }
      return originalLoad.apply(this, arguments);
    };
  }

  /**
   * Load all installed extensions
   */
  async loadExtensions() {
    // Get extensions directory from main app
    console.log('[ExtensionManager] Requesting extensions directory...');
    const extensionsDir = (await this.bridge.request('get-extensions-dir', {})) as string;
    this.extensionsDir = extensionsDir;
    ensureEsmVscodePackage(extensionsDir, (globalThis as any).__mrcodeVscodeApi ?? vscodeAPI);
    console.log('[ExtensionManager] Received extensions directory:', extensionsDir);

    if (!fs.existsSync(extensionsDir)) {
      console.error('[ExtensionManager] Extensions directory does not exist:', extensionsDir);
      return;
    }

    let enabledIds = new Set<string>();
    try {
      const enabled = await this.bridge.request('get-enabled-extensions', {});
      if (Array.isArray(enabled)) {
        enabledIds = new Set(enabled.filter((id): id is string => typeof id === 'string'));
      }
    } catch (error) {
      console.warn('[ExtensionManager] Failed to read enabled extensions:', error);
    }

    // Disable extensions that are no longer enabled
    for (const extensionId of Array.from(this.extensions.keys())) {
      if (enabledIds.has(extensionId)) {
        continue;
      }
      try {
        await this.deactivateExtension(extensionId);
      } catch (error) {
        console.error(`[ExtensionManager] Failed to deactivate ${extensionId}:`, error);
      }
      this.activationManager.unregisterExtension(extensionId);
      this.extensions.delete(extensionId);
    }

    console.log('[ExtensionManager] Reading directory contents...');
    const extensionDirs = fs
      .readdirSync(extensionsDir, { withFileTypes: true })
      .filter((dirent) => dirent.isDirectory())
      .map((dirent) => dirent.name);

    console.error('[ExtensionManager] Found extension directories:', extensionDirs);

    for (const dir of extensionDirs) {
      const extensionPath = path.join(extensionsDir, dir);
      try {
        const manifest = this.readManifest(extensionPath);
        const extensionId = `${manifest.publisher}.${manifest.name}`;
        if (!enabledIds.has(extensionId) || this.extensions.has(extensionId)) {
          continue;
        }
        console.log(`[ExtensionManager] Loading extension: ${dir}`);
        await this.loadExtension(extensionPath);
      } catch (error) {
        console.error(`[ExtensionManager] Failed to load extension ${dir}:`, error);
      }
    }

    console.log(`[ExtensionManager] Loaded ${this.extensions.size} extensions`);
  }

  /**
   * Activate extensions with "*" activation event
   */
  async activateImmediateExtensions() {
    const immediateExtensions = this.activationManager.getImmediateActivations();
    console.log(`[ExtensionManager] Activating ${immediateExtensions.length} immediate extensions`);
    for (const extensionId of immediateExtensions) {
      const extension = this.extensions.get(extensionId);
      if (!extension || extension.state === 'Active' || extension.state === 'Activating') {
        continue;
      }
      try {
        await this.activateExtension(extensionId);
      } catch (error) {
        console.error(
          `[ExtensionManager] Failed to activate immediate extension ${extensionId}:`,
          error
        );
      }
    }
  }

  private extensionFingerprint(extensionPath: string, manifest: ExtensionManifest): string {
    const statPart = (filePath: string) => {
      try {
        const stat = fs.statSync(filePath);
        return `${stat.size}:${stat.mtimeMs}`;
      } catch {
        return 'missing';
      }
    };
    const packagePart = statPart(path.join(extensionPath, 'package.json'));
    const mainPart = manifest.main ? statPart(path.join(extensionPath, manifest.main)) : 'none';
    return `${manifest.version}|${packagePart}|${mainPart}`;
  }

  private clearExtensionModuleCache(extensionPath: string): void {
    const resolvedRoot = path.resolve(extensionPath) + path.sep;
    for (const key of Object.keys(require.cache)) {
      if (key.startsWith(resolvedRoot)) {
        delete require.cache[key];
      }
    }
  }

  private readManifest(extensionPath: string): ExtensionManifest {
    const manifestPath = path.join(extensionPath, 'package.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error('Extension manifest not found');
    }
    return JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  }

  /**
   * Signal that startup is complete - activates onStartupFinished extensions
   */
  async signalStartupFinished(): Promise<void> {
    if (this.startupComplete) {
      return;
    }
    this.startupComplete = true;
    console.log('[ExtensionManager] Startup finished, triggering onStartupFinished activations');
    await this.activationManager.triggerStartupFinished();
  }

  // ==================== Activation Event Triggers ====================

  /**
   * Trigger activation for opening a file with a specific language
   */
  async triggerOnLanguage(languageId: string): Promise<void> {
    await this.activationManager.triggerOnLanguage(languageId);
  }

  /**
   * Trigger activation for executing a command
   */
  async triggerOnCommand(commandId: string): Promise<void> {
    await this.activationManager.triggerOnCommand(commandId);
  }

  /**
   * Trigger activation for a view becoming visible
   */
  async triggerOnView(viewId: string): Promise<void> {
    await this.activationManager.triggerOnView(viewId);
  }

  /**
   * Trigger activation for debugging
   */
  async triggerOnDebug(debugType?: string): Promise<void> {
    await this.activationManager.triggerOnDebug(debugType);
  }

  /**
   * Trigger activation for a URI scheme being opened
   */
  async triggerOnUri(scheme?: string): Promise<void> {
    await this.activationManager.triggerOnUri(scheme);
  }

  /**
   * Trigger activation for file system scheme
   */
  async triggerOnFileSystem(scheme: string): Promise<void> {
    await this.activationManager.triggerOnFileSystem(scheme);
  }

  /**
   * Trigger activation for authentication request
   */
  async triggerOnAuthenticationRequest(providerId: string): Promise<void> {
    await this.activationManager.triggerOnAuthenticationRequest(providerId);
  }

  /**
   * Trigger activation for webview panel
   */
  async triggerOnWebviewPanel(viewType: string): Promise<void> {
    await this.activationManager.triggerOnWebviewPanel(viewType);
  }

  /**
   * Trigger activation for custom editor
   */
  async triggerOnCustomEditor(viewType: string): Promise<void> {
    await this.activationManager.triggerOnCustomEditor(viewType);
  }

  /**
   * Trigger activation for notebook
   */
  async triggerOnNotebook(notebookType: string): Promise<void> {
    await this.activationManager.triggerOnNotebook(notebookType);
  }

  /**
   * Trigger activation for terminal profile
   */
  async triggerOnTerminalProfile(profileId: string): Promise<void> {
    await this.activationManager.triggerOnTerminalProfile(profileId);
  }

  /**
   * Trigger activation when workspace contains a pattern
   */
  async triggerWorkspaceContains(pattern: string): Promise<void> {
    if (pattern === '**/*' || pattern === '*') {
      await this.triggerWorkspaceContainsOnOpen();
      return;
    }
    await this.activationManager.triggerWorkspaceContains(pattern);
  }

  private async triggerWorkspaceContainsOnOpen(): Promise<void> {
    const patterns = this.activationManager.getPendingWorkspaceContainsPatterns();
    if (patterns.length === 0) {
      return;
    }

    let folders: string[] = [];
    try {
      const response = await this.bridge.request('workspace-get-folders', {});
      if (Array.isArray(response)) {
        folders = response.filter((value): value is string => typeof value === 'string');
      }
    } catch (error) {
      console.error('[ExtensionManager] Failed to get workspace folders:', error);
      return;
    }
    if (folders.length === 0) {
      return;
    }

    const matchers = patterns.map((pattern) => ({
      pattern,
      regex: workspaceGlobToRegExp(pattern),
    }));
    const matched = new Set<string>();
    const skipDirs = new Set(['node_modules', '.git', 'target', 'dist', 'out', '.next']);
    const maxEntries = 8000;
    const maxDepth = 8;
    let inspected = 0;

    const walk = async (root: string, dir: string, depth: number): Promise<void> => {
      if (depth > maxDepth || inspected >= maxEntries || matched.size === patterns.length) {
        return;
      }
      let entries: fs.Dirent[] = [];
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (inspected >= maxEntries || matched.size === patterns.length) {
          return;
        }
        if (skipDirs.has(entry.name)) {
          continue;
        }
        inspected += 1;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(root, fullPath, depth + 1);
        } else if (entry.isFile()) {
          const relativePath = path.relative(root, fullPath).split(path.sep).join('/');
          for (const matcher of matchers) {
            if (!matched.has(matcher.pattern) && matcher.regex.test(relativePath)) {
              matched.add(matcher.pattern);
            }
          }
        }
      }
    };

    for (const folder of folders) {
      await walk(folder, folder, 0);
    }

    for (const pattern of matched) {
      await this.activationManager.triggerWorkspaceContains(pattern);
    }
  }

  /**
   * Check if an extension is activated
   */
  isExtensionActivated(extensionId: string): boolean {
    return this.activationManager.isActivated(extensionId);
  }

  /**
   * Get pending activations for debugging
   */
  getPendingActivations(): Map<string, string[]> {
    return this.activationManager.getPendingActivations();
  }

  /**
   * Validates and performs a state transition for an extension.
   * Invalid transitions are logged but do not throw - graceful degradation.
   */
  private transitionExtension(id: string, to: ExtensionState): boolean {
    const extension = this.extensions.get(id);
    if (!extension) {
      console.error(`[ExtensionManager] Cannot transition unknown extension '${id}' to '${to}'`);
      return false;
    }

    const validTransitions: Record<ExtensionState, ExtensionState[]> = {
      'Registered': ['Activating'],
      'Activating': ['Active', 'Failed'],
      'Active': ['Deactivating'],
      'Deactivating': ['Inactive', 'Failed'],
      'Inactive': ['Activating'],
      'Failed': ['Activating'],
    };

    const allowed = validTransitions[extension.state];
    if (!allowed || !allowed.includes(to)) {
      console.error(
        `[ExtensionManager] Invalid state transition for '${id}': ${extension.state} -> ${to}. ` +
        `Allowed transitions from '${extension.state}': [${allowed?.join(', ') || 'none'}]`
      );
      return false;
    }

    console.log(`[ExtensionManager] ${id}: ${extension.state} -> ${to}`);
    extension.state = to;
    return true;
  }

  /**
   * Load a single extension
   */
  private activationEventsForManifest(manifest: ExtensionManifest): string[] {
    const events = new Set<string>(
      Array.isArray(manifest.activationEvents)
        ? manifest.activationEvents.filter((event): event is string => typeof event === 'string' && !!event)
        : []
    );
    const contributes = (manifest.contributes || {}) as Record<string, any>;
    const add = (event?: string) => {
      if (event) events.add(event);
    };
    if (Array.isArray(contributes.commands)) {
      for (const command of contributes.commands) {
        if (typeof command?.command === 'string') add(`onCommand:${command.command}`);
      }
    }
    if (Array.isArray(contributes.languages)) {
      for (const language of contributes.languages) {
        if (typeof language?.id === 'string') add(`onLanguage:${language.id}`);
      }
    }
    if (contributes.views && typeof contributes.views === 'object') {
      for (const views of Object.values(contributes.views)) {
        if (!Array.isArray(views)) continue;
        for (const view of views) {
          if (typeof view?.id === 'string') add(`onView:${view.id}`);
        }
      }
    }
    if (Array.isArray(contributes.debuggers)) {
      for (const debuggerContribution of contributes.debuggers) {
        const type = debuggerContribution?.type;
        if (typeof type === 'string') {
          add(`onDebug:${type}`);
          add(`onDebugResolve:${type}`);
          if (debuggerContribution?.configurationAttributes) {
            add('onDebugInitialConfigurations');
            add('onDebugDynamicConfigurations');
          }
        }
      }
    }
    if (Array.isArray(contributes.notebooks)) {
      for (const notebook of contributes.notebooks) {
        if (typeof notebook?.type === 'string') add(`onNotebook:${notebook.type}`);
      }
    }
    if (Array.isArray(contributes.customEditors)) {
      for (const editor of contributes.customEditors) {
        if (typeof editor?.viewType === 'string') add(`onCustomEditor:${editor.viewType}`);
      }
    }
    if (Array.isArray(contributes.terminal)) {
      for (const terminal of contributes.terminal) {
        if (typeof terminal?.id === 'string') add(`onTerminalProfile:${terminal.id}`);
      }
    }
    if (Array.isArray(contributes.authentication)) {
      for (const auth of contributes.authentication) {
        if (typeof auth?.id === 'string') add(`onAuthenticationRequest:${auth.id}`);
      }
    }
    if (Array.isArray(contributes.walkthroughs)) {
      for (const walkthrough of contributes.walkthroughs) {
        if (typeof walkthrough?.id === 'string') add(`onWalkthrough:${walkthrough.id}`);
      }
    }
    if (events.size === 0) {
      add('*');
    }
    return Array.from(events);
  }

  private async loadExtension(extensionPath: string) {
    const manifest = this.readManifest(extensionPath);

    const extensionId = `${manifest.publisher}.${manifest.name}`;

    this.clearExtensionModuleCache(extensionPath);
    this.fingerprints.set(
      extensionId,
      this.extensionFingerprint(extensionPath, manifest)
    );
    this.extensions.set(extensionId, {
      id: extensionId,
      manifest,
      extensionPath,
      state: 'Registered',
    });

    vscodeAPI.registerLoadedExtension(
      extensionId,
      extensionPath,
      manifest,
      false,
      undefined
    );
    vscodeAPI.setExtensionActivationHandler(extensionId, async () => {
      await this.activateExtension(extensionId);
      const loaded = this.extensions.get(extensionId);
      return loaded?.exports;
    });

    const activationEvents = this.activationEventsForManifest(manifest);
    this.activationManager.registerExtension(extensionId, activationEvents);
    console.log(`[ExtensionManager] Loaded: ${extensionId}`);
  }

  private async ensureExtensionLoaded(extensionId: string): Promise<LoadedExtension> {
    let extension = this.extensions.get(extensionId);
    if (!extension) {
      const extensionsDir =
        this.extensionsDir || ((await this.bridge.request('get-extensions-dir', {})) as string);
      this.extensionsDir = extensionsDir;
      const extensionPath = path.join(extensionsDir, extensionId);
      if (!fs.existsSync(extensionPath)) {
        throw new Error(`Extension not found: ${extensionId}`);
      }
      await this.loadExtension(extensionPath);
      extension = this.extensions.get(extensionId);
    }
    if (!extension) {
      throw new Error(`Extension not found: ${extensionId}`);
    }
    return extension;
  }

  private createExtensionContext(
    extensionId: string,
    extension: LoadedExtension,
    storagePaths: { global: string; workspace: string; logs: string }
  ): vscodeAPI.ExtensionContext {
    const globalState = new PersistentMemento(path.join(storagePaths.global, 'globalState.json'));
    const workspaceState = new PersistentMemento(
      path.join(storagePaths.workspace, 'workspaceState.json')
    );
    const extensionObject = vscodeAPI.extensions.getExtension(extensionId);
    return {
      subscriptions: [],
      extensionPath: extension.extensionPath,
      extensionUri: vscodeAPI.Uri.file(extension.extensionPath),
      extension: extensionObject as vscodeAPI.Extension<unknown>,
      globalState,
      workspaceState,
      secrets: new SecretStorageImpl(this.bridge, extensionId),
      extensionMode: 1,
      asAbsolutePath: (relativePath: string) => {
        const resolved = path.resolve(extension.extensionPath, relativePath);
        if (
          !resolved.startsWith(extension.extensionPath + path.sep) &&
          resolved !== extension.extensionPath
        ) {
          throw new Error(`Path escapes extension directory: ${relativePath}`);
        }
        return resolved;
      },
      environmentVariableCollection: new vscodeAPI.EnvironmentVariableCollection((snapshot) => {
        void this.bridge
          .send('updateEnvironmentVariableCollection', {
            extensionId,
            collection: snapshot,
          })
          .catch((error: unknown) => {
            console.warn(`[ExtensionManager] Failed to update environment variables for ${extensionId}:`, error);
          });
      }),
      storagePath: storagePaths.workspace,
      storageUri: vscodeAPI.Uri.file(storagePaths.workspace),
      globalStoragePath: storagePaths.global,
      globalStorageUri: vscodeAPI.Uri.file(storagePaths.global),
      logPath: storagePaths.logs,
      logUri: vscodeAPI.Uri.file(storagePaths.logs),
    };
  }

  async activateExtension<T = any>(extensionId: string): Promise<T> {
    const extension = await this.ensureExtensionLoaded(extensionId);

    if (extension.state === 'Active') {
      return extension.exports as T;
    }
    const existing = this.activationPromises.get(extensionId);
    if (existing) {
      return existing as Promise<T>;
    }

    const activationPromise = this.doActivateExtension(extensionId, extension).finally(() => {
      if (this.activationPromises.get(extensionId) === activationPromise) {
        this.activationPromises.delete(extensionId);
      }
    });
    this.activationPromises.set(extensionId, activationPromise);
    return activationPromise as Promise<T>;
  }

  private async doActivateExtension(extensionId: string, extension: LoadedExtension): Promise<any> {
    if (!this.transitionExtension(extensionId, 'Activating')) {
      throw new Error(`Extension cannot be activated from state ${extension.state}: ${extensionId}`);
    }

    let context: vscodeAPI.ExtensionContext | undefined;
    this.log(`[ExtensionManager] Activating: ${extensionId}`);

    try {
      const dependencies = extension.manifest.extensionDependencies || [];
      for (const dependencyId of dependencies) {
        let dependency: LoadedExtension;
        try {
          dependency = await this.ensureExtensionLoaded(dependencyId);
        } catch (error: any) {
          throw new Error(
            `Extension '${extensionId}' depends on '${dependencyId}' which is not installed: ${
              error?.message || error
            }`
          );
        }
        try {
          await this.activateExtension(dependencyId);
        } catch (error: any) {
          throw new Error(
            `Extension '${extensionId}' failed to activate dependency '${dependencyId}': ${
              error?.message || error
            }`
          );
        }
        void dependency;
      }

      if (!extension.manifest.main) {
        extension.context = undefined;
        extension.exports = undefined;
        this.transitionExtension(extensionId, 'Active');
        vscodeAPI.updateExtensionActivation(extensionId, undefined);
        this.log(`[ExtensionManager] Activated (no main): ${extensionId}`);
        this.activationManager.markActivated(extensionId);
        return undefined;
      }

      const rawMainPath = path.resolve(extension.extensionPath, extension.manifest.main);
      let mainPath = rawMainPath;
      try {
        mainPath = require.resolve(rawMainPath);
      } catch {
        throw new Error(`Extension main file not found: ${rawMainPath}`);
      }

      const storageInfo = (await this.bridge.request('get-extension-storage', {
        extensionId,
      })) as { global: string; workspace: string; logs: string };
      const storagePaths = {
        global: storageInfo.global,
        workspace: storageInfo.workspace,
        logs: storageInfo.logs || path.join(storageInfo.global, '..', 'logs'),
      };

      context = this.createExtensionContext(extensionId, extension, storagePaths);
      const extensionModule = require(mainPath);

      const exports = await vscodeAPI.__withExtensionActivation(extensionId, async () => {
        if (typeof extensionModule.activate === 'function') {
          return await extensionModule.activate(context);
        }
        return undefined;
      });

      extension.context = context;
      extension.exports = exports;
      if (!this.transitionExtension(extensionId, 'Active')) {
        throw new Error(`Failed to finalize activation state for ${extensionId}`);
      }
      vscodeAPI.updateExtensionActivation(extensionId, exports);
      this.activationManager.markActivated(extensionId);
      this.log(`[ExtensionManager] Activated: ${extensionId}`);
      return exports;
    } catch (error: any) {
      const message = error?.stack || error?.message || String(error);
      this.log(`[ExtensionManager] Failed to activate ${extensionId}: ${message}`);
      void this.bridge.send('output-channel-show', { channel: 'Extension Host' }).catch(() => {});
      if (context?.subscriptions) {
        for (const subscription of context.subscriptions) {
          try {
            subscription?.dispose?.();
          } catch (disposeError) {
            this.log(
              `[ExtensionManager] Subscription dispose failed for ${extensionId}: ${
                (disposeError as Error)?.message || disposeError
              }`
            );
          }
        }
        context.subscriptions.length = 0;
      }
      void this.bridge
        .send('updateEnvironmentVariableCollection', {
          extensionId,
          collection: { global: [], scoped: {} },
        })
        .catch(() => {});
      const current = this.extensions.get(extensionId);
      if (current && current.state === 'Activating') {
        this.transitionExtension(extensionId, 'Failed');
      }
      vscodeAPI.markExtensionInactive(extensionId);
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  async deactivateExtension(extensionId: string): Promise<void> {
    const extension = this.extensions.get(extensionId);
    if (!extension) {
      this.activationManager.unregisterExtension(extensionId);
      vscodeAPI.unregisterLoadedExtension(extensionId);
      return;
    }

    if (extension.state !== 'Active') {
      this.activationManager.unregisterExtension(extensionId);
      this.extensions.delete(extensionId);
      this.fingerprints.delete(extensionId);
      vscodeAPI.unregisterLoadedExtension(extensionId);
      return;
    }

    if (!this.transitionExtension(extensionId, 'Deactivating')) {
      return;
    }

    this.log(`[ExtensionManager] Deactivating: ${extensionId}`);

    try {
      if (extension.manifest.main) {
        const rawMainPath = path.resolve(extension.extensionPath, extension.manifest.main);
        let mainPath = rawMainPath;
        try {
          mainPath = require.resolve(rawMainPath);
        } catch {
          mainPath = rawMainPath;
        }
        const extensionModule = require(mainPath);
        if (typeof extensionModule.deactivate === 'function') {
          await extensionModule.deactivate(extension.context);
        }
      }
    } catch (error: any) {
      this.log(
        `[ExtensionManager] Failed to deactivate ${extensionId}: ${error?.message || error}`
      );
    } finally {
      void this.bridge
        .send('updateEnvironmentVariableCollection', {
          extensionId,
          collection: { global: [], scoped: {} },
        })
        .catch(() => {});
      if (extension.context?.subscriptions) {
        for (const subscription of extension.context.subscriptions) {
          try {
            subscription?.dispose?.();
          } catch (error) {
            this.log(
              `[ExtensionManager] Subscription dispose failed for ${extensionId}: ${
                (error as Error)?.message || error
              }`
            );
          }
        }
      }
      const latest = this.extensions.get(extensionId);
      if (latest?.state === 'Deactivating') {
        this.transitionExtension(extensionId, 'Inactive');
      }
      this.activationPromises.delete(extensionId);
      this.extensions.delete(extensionId);
      this.fingerprints.delete(extensionId);
      this.activationManager.unregisterExtension(extensionId);
      vscodeAPI.unregisterLoadedExtension(extensionId);
      this.log(`[ExtensionManager] Deactivated: ${extensionId}`);
    }
  }

  /**
   * Deactivate all extensions
   */
  async deactivateAll() {
    const activeExtensions = Array.from(this.extensions.values()).filter((ext) => ext.state === 'Active');

    for (const extension of activeExtensions) {
      await this.deactivateExtension(extension.id);
    }
  }

  /**
   * Get all loaded extensions
   */
  getAllExtensions(): LoadedExtension[] {
    return Array.from(this.extensions.values());
  }

  /**
   * Get a specific extension
   */
  getExtension(extensionId: string): LoadedExtension | undefined {
    return this.extensions.get(extensionId);
  }

  /**
   * Reload extensions from disk (e.g., after installing a new one)
   */
  async reloadExtensions(): Promise<void> {
    console.error('[ExtensionManager] Reloading extensions...');
    const extensionsDir = (await this.bridge.request('get-extensions-dir', {})) as string;
    this.extensionsDir = extensionsDir;
    ensureEsmVscodePackage(extensionsDir, (globalThis as any).__mrcodeVscodeApi ?? vscodeAPI);

    if (!fs.existsSync(extensionsDir)) {
      return;
    }

    let enabledIds = new Set<string>();
    try {
      const enabled = await this.bridge.request('get-enabled-extensions', {});
      if (Array.isArray(enabled)) {
        enabledIds = new Set(enabled.filter((id): id is string => typeof id === 'string'));
      }
    } catch (error) {
      console.warn('[ExtensionManager] Failed to read enabled extensions:', error);
    }

    for (const extensionId of Array.from(this.extensions.keys())) {
      if (enabledIds.has(extensionId)) {
        continue;
      }
      const extension = this.extensions.get(extensionId);
      if (extension) {
        await this.deactivateExtension(extensionId);
        this.clearExtensionModuleCache(extension.extensionPath);
      }
      this.activationManager.unregisterExtension(extensionId);
      this.extensions.delete(extensionId);
      this.fingerprints.delete(extensionId);
      vscodeAPI.unregisterLoadedExtension(extensionId);
    }

    const extensionDirs = fs
      .readdirSync(extensionsDir, { withFileTypes: true })
      .filter((dirent) => dirent.isDirectory() && !dirent.name.startsWith('.'))
      .map((dirent) => dirent.name);

    const reloadedIds: string[] = [];

    for (const dir of extensionDirs) {
      const extensionPath = path.join(extensionsDir, dir);
      try {
        const manifest = this.readManifest(extensionPath);
        const extensionId = `${manifest.publisher}.${manifest.name}`;
        if (!enabledIds.has(extensionId)) {
          continue;
        }
        const fingerprint = this.extensionFingerprint(extensionPath, manifest);
        const existing = this.extensions.get(extensionId);
        if (
          existing &&
          existing.extensionPath === extensionPath &&
          this.fingerprints.get(extensionId) === fingerprint
        ) {
          continue;
        }

        let wasActive = false;
        if (existing) {
          wasActive = existing.state === 'Active' || existing.state === 'Activating';
          await this.deactivateExtension(extensionId);
          this.activationManager.unregisterExtension(extensionId);
          this.extensions.delete(extensionId);
          this.fingerprints.delete(extensionId);
          vscodeAPI.unregisterLoadedExtension(extensionId);
        }

        await this.loadExtension(extensionPath);
        reloadedIds.push(extensionId);
        if (wasActive) {
          await this.activateExtension(extensionId);
        }
      } catch (error) {
        console.error(`[ExtensionManager] Failed to reload extension ${dir}:`, error);
      }
    }

    for (const extensionId of this.activationManager.getImmediateActivations()) {
      const extension = this.extensions.get(extensionId);
      if (!extension || extension.state === 'Active' || extension.state === 'Activating') {
        continue;
      }
      if (!reloadedIds.includes(extensionId)) {
        continue;
      }
      try {
        await this.activateExtension(extensionId);
      } catch (error) {
        console.error(
          `[ExtensionManager] Failed to activate immediate extension ${extensionId}:`,
          error
        );
      }
    }

    if (this.startupComplete) {
      await this.activationManager.triggerStartupFinished();
    }
  }

  /**
   * Uninstall an extension (deactivate and remove from filesystem)
   */
  async uninstallExtension(extensionId: string): Promise<void> {
    const extension = this.extensions.get(extensionId);

    // Deactivate if active
    if (extension?.state === 'Active') {
      await this.deactivateExtension(extensionId);
    }

    // Unregister from activation manager
    this.activationManager.unregisterExtension(extensionId);

    let extensionPath = extension?.extensionPath;
    if (!extensionPath) {
      if (!this.extensionsDir) {
        this.extensionsDir = (await this.bridge.request('get-extensions-dir', {})) as string;
      }
      if (this.extensionsDir) {
        extensionPath = path.join(this.extensionsDir, extensionId);
      }
    }

    try {
      if (extensionPath) {
        // Remove extension directory
        await fs.promises.rm(extensionPath, { recursive: true, force: true });
        console.error(`[ExtensionManager] Removed extension directory: ${extensionPath}`);
      }

      // Remove from loaded extensions map
      this.extensions.delete(extensionId);

      console.error(`[ExtensionManager] Successfully uninstalled extension: ${extensionId}`);
    } catch (error) {
      console.error(`[ExtensionManager] Failed to uninstall extension: ${error}`);
      throw new Error(`Failed to uninstall extension: ${error}`);
    }
  }
}
