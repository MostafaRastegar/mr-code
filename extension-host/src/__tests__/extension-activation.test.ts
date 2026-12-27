import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ExtensionHostBridge } from '../bridge';
import { ExtensionManager } from '../extensions/manager';
import * as vscodeAPI from '../api/vscode';

class FakeBridge extends EventEmitter {
  sent: Array<{ type: string; payload: any }> = [];

  constructor(private readonly extensionsDir: string, private readonly storageDir: string) {
    super();
  }

  async send(type: string, payload: unknown): Promise<void> {
    this.sent.push({ type, payload });
  }

  async request(type: string, payload: any): Promise<unknown> {
    switch (type) {
      case 'get-extensions-dir':
        return this.extensionsDir;
      case 'get-enabled-extensions':
        return [];
      case 'get-extension-storage': {
        const extensionId = payload?.extensionId ?? 'unknown';
        const root = path.join(this.storageDir, extensionId);
        const globalDir = path.join(root, 'global');
        const workspaceDir = path.join(root, 'workspace');
        const logsDir = path.join(root, 'logs');
        fs.mkdirSync(globalDir, { recursive: true });
        fs.mkdirSync(workspaceDir, { recursive: true });
        fs.mkdirSync(logsDir, { recursive: true });
        return { global: globalDir, workspace: workspaceDir, logs: logsDir };
      }
      case 'workspace-get-folders':
        return [];
      case 'workspace-get-configuration':
        return {
          config: {},
          flat: { defaults: {}, global: {}, workspace: {}, effective: {} },
        };
      case 'workspace-get-open-documents':
        return { documents: [], activeEditor: null };
      case 'executeCommandRequest':
        return { success: false, error: `Command not found: ${payload?.command}` };
      default:
        return {};
    }
  }
}

function writeExtension(
  root: string,
  id: string,
  manifest: Record<string, unknown>,
  main: string
): void {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: id.split('.')[1],
      publisher: id.split('.')[0],
      version: '1.0.0',
      main: './main.js',
      activationEvents: ['*'],
      ...manifest,
    })
  );
  fs.writeFileSync(path.join(dir, 'main.js'), main);
}

describe('ExtensionManager lifecycle', () => {
  let tempDir: string;
  let extensionsDir: string;
  let storageDir: string;
  let bridge: FakeBridge;
  let manager: ExtensionManager;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrcode-ext-lifecycle-'));
    extensionsDir = path.join(tempDir, 'extensions');
    storageDir = path.join(tempDir, 'storage');
    fs.mkdirSync(extensionsDir, { recursive: true });
    fs.mkdirSync(storageDir, { recursive: true });

    writeExtension(
      extensionsDir,
      'pub.good',
      {},
      `
        const vscode = globalThis.__mrcodeVscodeApi || require('vscode');
        globalThis.__goodActivations = (globalThis.__goodActivations || 0) + 1;
        exports.activate = async function(context) {
          context.globalState.setKeysForSync(['hello']);
          await context.globalState.update('hello', 'world');
          const document = await vscode.workspace.openTextDocument(vscode.Uri.parse('untitled:Untitled-1'));
          const disposable = vscode.commands.registerCommand('pub.good.hello', (name) => 'hi ' + name);
          context.subscriptions.push(disposable);
          return {
            key: context.globalState.get('hello'),
            version: vscode.version,
            matched: vscode.languages.match('plaintext', document) > 0,
            isUntitled: document.isUntitled,
            extensionUriPath: vscode.Uri.joinPath(context.extensionUri, 'main.js').fsPath,
            syncKeys: typeof context.globalState.setKeysForSync === 'function'
          };
        };
      `
    );

    writeExtension(
      extensionsDir,
      'pub.slow',
      {},
      `
        exports.activate = async function() {
          globalThis.__slowActivations = (globalThis.__slowActivations || 0) + 1;
          await new Promise((resolve) => setTimeout(resolve, 25));
          return { slow: true, count: globalThis.__slowActivations };
        };
      `
    );

    writeExtension(
      extensionsDir,
      'pub.boom',
      {},
      `
        exports.activate = async function() {
          throw new Error('boom failure');
        };
      `
    );

    writeExtension(
      extensionsDir,
      'pub.parent',
      { extensionDependencies: ['pub.boom'] },
      `
        exports.activate = async function() { return { parent: true }; };
      `
    );

    writeExtension(
      extensionsDir,
      'pub.missingdep',
      { extensionDependencies: ['pub.doesnotexist'] },
      `
        exports.activate = async function() { return {}; };
      `
    );

    writeExtension(
      extensionsDir,
      'pub.providers',
      {},
      `
        const vscode = globalThis.__mrcodeVscodeApi || require('vscode');
        exports.activate = async function(context) {
          const hover = vscode.languages.registerHoverProvider('plaintext', {
            provideHover(document, position) {
              return new vscode.Hover(
                new vscode.MarkdownString('hover:' + document.lineAt(position.line).text),
                new vscode.Range(position, position)
              );
            }
          });
          const completion = vscode.languages.registerCompletionItemProvider('plaintext', {
            provideCompletionItems(document, position) {
              const item = new vscode.CompletionItem('item-' + position.character, vscode.CompletionItemKind.Function);
              item.detail = 'detail';
              return [item];
            }
          }, '.');
          const rangeSemantic = vscode.languages.registerDocumentRangeSemanticTokensProvider('plaintext', {
            provideDocumentRangeSemanticTokens(document, range) {
              return new vscode.SemanticTokens(new Uint32Array([0, 0, 1, 0, 0]));
            }
          }, new vscode.SemanticTokensLegend(['keyword'], ['declaration']));
          const definition = vscode.languages.registerDefinitionProvider('plaintext', {
            provideDefinition(document, position) {
              return new vscode.Location(vscode.Uri.parse('untitled:Target'), new vscode.Range(0, 0, 0, 1));
            }
          });
          context.subscriptions.push(hover, completion, rangeSemantic, definition);
          return { providersReady: true };
        };
      `
    );

    bridge = new FakeBridge(extensionsDir, storageDir);
    manager = new ExtensionManager(bridge as unknown as ExtensionHostBridge);
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('activates a real fixture extension with VS Code-compatible APIs', async () => {
    const exports = await manager.activateExtension('pub.good');
    expect(exports).toMatchObject({
      key: 'world',
      version: '1.110.0',
      matched: true,
      isUntitled: true,
      syncKeys: true,
    });
    expect(String((exports as any).extensionUriPath).endsWith('main.js')).toBe(true);
    expect((globalThis as any).__goodActivations).toBe(1);
    expect(manager.getExtension('pub.good')?.state).toBe('Active');

    const extension = vscodeAPI.extensions.getExtension<any>('pub.good');
    expect(extension?.isActive).toBe(true);
    expect(extension?.exports).toEqual(exports);

    const again = await extension?.activate();
    expect(again).toEqual(exports);
    expect((globalThis as any).__goodActivations).toBe(1);

    await expect(vscodeAPI.commands.executeCommand('pub.good.hello', 'MRCode')).resolves.toBe(
      'hi MRCode'
    );
  });

  it('deduplicates concurrent activation calls', async () => {
    const [first, second, third] = await Promise.all([
      manager.activateExtension('pub.slow'),
      manager.activateExtension('pub.slow'),
      vscodeAPI.extensions.getExtension('pub.slow')?.activate(),
    ]);
    expect(first).toEqual({ slow: true, count: 1 });
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect((globalThis as any).__slowActivations).toBe(1);
    expect(manager.getExtension('pub.slow')?.state).toBe('Active');
  });

  it('propagates activation errors and does not report failed extensions as active', async () => {
    await expect(manager.activateExtension('pub.boom')).rejects.toThrow('boom failure');
    expect(manager.getExtension('pub.boom')?.state).toBe('Failed');
    expect(vscodeAPI.extensions.getExtension('pub.boom')?.isActive).toBe(false);
    expect(vscodeAPI.extensions.getExtension('pub.boom')?.exports).toBeUndefined();

    const logEntries = bridge.sent.filter((entry) => entry.type === 'output-channel-append');
    const logText = logEntries
      .map((entry) => `${entry.payload?.channel ?? ''}:${entry.payload?.value ?? ''}`)
      .join('\n');
    expect(logText).toContain('Extension Host');
    expect(logText).toContain('Failed to activate pub.boom');
    expect(logText).toContain('boom failure');
  });

  it('fails parent activation when a dependency fails or is missing', async () => {
    await expect(manager.activateExtension('pub.parent')).rejects.toThrow(
      /failed to activate dependency 'pub\.boom'/i
    );
    expect(manager.getExtension('pub.parent')?.state).toBe('Failed');

    await expect(manager.activateExtension('pub.missingdep')).rejects.toThrow(
      /depends on 'pub\.doesnotexist' which is not installed/i
    );
    expect(manager.getExtension('pub.missingdep')?.state).toBe('Failed');
  });

  it('dispatches registered language providers through provider-id commands', async () => {
    const exports = await manager.activateExtension('pub.providers');
    expect(exports).toEqual({ providersReady: true });

    const byType = (type: string) =>
      bridge.sent.find((entry) => entry.type === type)?.payload as any;
    const hoverRegistration = byType('registerHoverProvider');
    const completionRegistration = byType('registerCompletionProvider');
    const rangeSemanticRegistration = byType('registerRangeSemanticTokensProvider');
    const definitionRegistration = byType('registerDefinitionProvider');
    expect(hoverRegistration?.providerId).toBeTruthy();
    expect(completionRegistration?.providerId).toBeTruthy();
    expect(rangeSemanticRegistration?.providerId).toBeTruthy();
    expect(definitionRegistration?.providerId).toBeTruthy();
    expect(hoverRegistration.owner).toBe('pub.providers');
    expect(completionRegistration.triggerCharacters).toEqual(['.']);

    const document = await vscodeAPI.workspace.openTextDocument('untitled:ProviderTest');
    expect(document.getText()).toBe('');
    const uri = document.uri.toString();

    const hover = await vscodeAPI.commands.executeCommand(
      `${hoverRegistration.providerId}.provideHover`,
      uri,
      { line: 0, character: 0 }
    );
    expect(hover.contents.value).toContain('hover:');

    const completion = await vscodeAPI.commands.executeCommand(
      `${completionRegistration.providerId}.provideCompletionItems`,
      uri,
      { line: 0, character: 3 }
    );
    expect(completion.items[0]).toMatchObject({
      label: 'item-3',
      detail: 'detail',
    });

    const definition = await vscodeAPI.commands.executeCommand(
      `${definitionRegistration.providerId}.provideDefinition`,
      uri,
      { line: 0, character: 0 }
    );
    expect(definition).toMatchObject({ uri: 'untitled:Target' });

    const semantic = await vscodeAPI.commands.executeCommand(
      `${rangeSemanticRegistration.providerId}.provideDocumentRangeSemanticTokens`,
      uri,
      { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }
    );
    expect(semantic.data).toEqual([0, 0, 1, 0, 0]);
  });

  it('deactivates extensions and disposes their subscriptions', async () => {
    await manager.deactivateExtension('pub.good');
    expect(manager.getExtension('pub.good')).toBeUndefined();
    expect(vscodeAPI.extensions.getExtension('pub.good')).toBeUndefined();
    await expect(vscodeAPI.commands.executeCommand('pub.good.hello', 'x')).rejects.toThrow(
      /Command not found/
    );
  });
});
