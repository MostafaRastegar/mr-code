import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  normalizeTerminalOptions,
  normalizeTerminalSnapshot,
  parseTerminalBridgeDescriptor,
  terminalBridgeFileName,
} from '../src/terminalContent';
import { TerminalBridge } from '../src/extension/terminalBridge';
import {
  formatTerminalComposerBlock,
  formatTerminalReference,
  hasTerminalMention,
  replaceTerminalMentions,
} from '../webview/src/components/agent/helpers';
import terminalPlugin from '../builtin/opencode/plugins/mrc-terminal';

test('normalizes terminal read options with safe bounds', () => {
  assert.deepEqual(normalizeTerminalOptions({}), {
    maxLines: 200,
    includeSelection: true,
  });
  assert.deepEqual(
    normalizeTerminalOptions({ terminalId: '  t1 ', maxLines: 99999, includeSelection: false }),
    { terminalId: 't1', maxLines: 2000, includeSelection: false }
  );
  assert.equal(normalizeTerminalOptions({ maxLines: 0 }).maxLines, 200);
});

test('normalizes terminal snapshots and bridge descriptors', () => {
  const snapshot = normalizeTerminalSnapshot({
    available: true,
    id: 't1',
    name: 'Terminal 1',
    active: true,
    content: 'a\nb',
    selection: 'a',
    truncated: false,
    terminals: [{ id: 't1', name: 'Terminal 1', active: true }, { bad: true }],
  });
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.lineCount, 2);
  assert.equal(snapshot.terminals.length, 1);

  const unavailable = normalizeTerminalSnapshot(null, 'fallback');
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.error, 'fallback');

  assert.match(terminalBridgeFileName('/workspace'), /^\.mrc-agent-terminal-[a-f0-9]{16}\.json$/);
  assert.match(
    terminalBridgeFileName('/workspace', 'vscode'),
    /^\.mrc-agent-terminal-[a-f0-9]{16}-vscode\.json$/
  );
  assert.equal(
    parseTerminalBridgeDescriptor(
      JSON.stringify({ port: 4321, token: 'secret', workspaceRoot: '/w', pid: 12 })
    )?.port,
    4321
  );
  assert.equal(parseTerminalBridgeDescriptor('{'), null);
  assert.equal(parseTerminalBridgeDescriptor(JSON.stringify({ port: 0, token: '' })), null);
});

test('formats terminal output and selection for the composer', () => {
  const block = formatTerminalComposerBlock({
    available: true,
    name: 'Terminal 1',
    active: true,
    content: 'build failed\nsee logs',
    selection: 'build failed',
    truncated: true,
  });
  assert.match(block, /Terminal `Terminal 1`/);
  assert.match(block, /active/);
  assert.match(block, /truncated/);
  assert.match(block, /```text\nbuild failed\nsee logs\n```/);
  assert.match(block, /Selected terminal text:\n```text\nbuild failed\n```/);
  assert.equal(formatTerminalComposerBlock({ available: true, content: '  ' }), '');
});

test('resolves @terminal mentions into live terminal blocks', () => {
  const block = formatTerminalComposerBlock({
    available: true,
    name: 'Terminal 1',
    content: 'fresh output',
  });
  assert.equal(hasTerminalMention('explain this'), false);
  assert.equal(hasTerminalMention('explain @terminal'), true);
  assert.equal(hasTerminalMention('@terminal'), true);
  assert.equal(hasTerminalMention('email@terminal.com'), false);
  const replaced = replaceTerminalMentions('why did this fail? @terminal', block);
  assert.match(replaced, /^why did this fail\? Current terminal output from Terminal `Terminal 1`/);
  assert.match(replaced, /fresh output/);
  assert.doesNotMatch(replaced, /@terminal/);
  const reference = formatTerminalReference({ available: true, name: 'Terminal 1' });
  assert.match(reference, /Terminal 1/);
  assert.match(reference, /read_terminal/);
  assert.doesNotMatch(reference, /fresh output/);
  assert.equal(formatTerminalReference({ available: false }), '');
});

test('terminal bridge serves authenticated snapshots and cleans up', async () => {
  const configDir = mkdtempSync(join(tmpdir(), 'mrc-terminal-bridge-'));
  const bridge = new TerminalBridge(
    async (options) => normalizeTerminalSnapshot({
      available: true,
      id: options.terminalId ?? 'active',
      name: 'Terminal 1',
      active: true,
      content: 'hello terminal',
      selection: options.includeSelection ? 'selected' : '',
      terminals: [],
    }),
    () => '/workspace',
    configDir
  );
  try {
    await bridge.start();
    const filePath = join(configDir, terminalBridgeFileName('/workspace'));
    const descriptor = parseTerminalBridgeDescriptor(readFileSync(filePath, 'utf8'));
    assert.ok(descriptor);
    const response = await fetch(`http://127.0.0.1:${descriptor.port}/terminal?maxLines=50`, {
      headers: { 'x-mrc-token': descriptor.token },
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.content, 'hello terminal');
    assert.equal(payload.selection, 'selected');

    const denied = await fetch(`http://127.0.0.1:${descriptor.port}/terminal`, {
      headers: { 'x-mrc-token': 'wrong' },
    });
    assert.equal(denied.status, 403);
  } finally {
    await bridge.dispose();
    assert.equal(existsSync(join(configDir, terminalBridgeFileName('/workspace'))), false);
    rmSync(configDir, { recursive: true, force: true });
  }
});

test('bundled OpenCode plugin registers read_terminal and reads through the bridge', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mrc-terminal-plugin-'));
  const configDir = join(root, 'opencode');
  const previousXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = root;
  let content = 'plugin live output';
  const bridge = new TerminalBridge(
    async () => normalizeTerminalSnapshot({
      available: true,
      id: 't1',
      name: 'Terminal 1',
      active: true,
      content,
      selection: '',
      terminals: [{ id: 't1', name: 'Terminal 1', active: true }],
    }),
    () => '/workspace',
    configDir
  );
  try {
    await bridge.start();
    let definition: any = null;
    const ctx = {
      location: { directory: '/workspace' },
      tool: {
        transform: async (callback: (editor: any) => void) => {
          callback({
            add: (tool: any) => {
              definition = tool;
            },
          });
        },
      },
    };
    await (terminalPlugin as any).setup(ctx);
    assert.ok(definition);
    assert.equal(definition.name, 'read_terminal');
    const result = await definition.execute({ maxLines: 50 }, {});
    assert.match(result.content, /Terminal: Terminal 1/);
    assert.match(result.content, /plugin live output/);

    setTimeout(() => {
      content = 'next log line';
    }, 500);
    const waited = await definition.execute({ maxLines: 50, waitSeconds: 2 }, {});
    assert.match(waited.content, /New terminal output arrived/);
    assert.match(waited.content, /next log line/);
  } finally {
    await bridge.dispose();
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
    rmSync(root, { recursive: true, force: true });
  }
});
