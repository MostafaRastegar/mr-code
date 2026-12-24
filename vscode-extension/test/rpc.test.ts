import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleRpcRequest, type HostDeps } from '../src/rpc';
import type { AgentManager } from '../src/opencode/manager';

const repoRoot = join(__dirname, '..', '..');

function collectCommands(): string[] {
  const source = readFileSync(join(repoRoot, 'src', 'lib', 'agent', 'api.ts'), 'utf8');
  const commands = new Set<string>();
  const pattern = /invoke(?:<[^>]*>)?\(\s*'(agent_[a-z_]+)'/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    commands.add(match[1]);
  }
  for (const extra of ['agent_get_status', 'agent_detect', 'agent_start_server', 'agent_stop_server']) {
    commands.add(extra);
  }
  return Array.from(commands).sort();
}

function createDeps(calls: Array<{ method: string; args: unknown[] }>): HostDeps {
  const manager = new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined;
        return (...args: unknown[]) => {
          calls.push({ method: prop, args });
          return Promise.resolve({ data: [] });
        };
      },
    }
  ) as AgentManager;
  return {
    manager,
    workspaceRoot: '/workspace',
    getBinaryPath: () => '',
    openFileDialog: async () => ['/tmp/file'],
    openSettings: async () => {},
    openCenter: async () => {},
    closeCenter: async () => {},
    confirm: async () => true,
    input: async () => 'value',
    notify: async () => {},
  };
}

describe('RPC command coverage', () => {
  it('handles every agent command used by the MRCode agent UI', async () => {
    const commands = collectCommands();
    expect(commands.length).toBeGreaterThan(50);
    for (const command of commands) {
      const calls: Array<{ method: string; args: unknown[] }> = [];
      const deps = createDeps(calls);
      const result = await handleRpcRequest(
        command,
        {
          sessionId: 'ses_1',
          session_id: 'ses_1',
          requestId: 'per_1',
          messageId: 'msg_1',
          providerId: 'openai',
          modelId: 'gpt',
          integrationId: 'int',
          methodId: 'm',
          attemptId: 'a',
          credentialId: 'cred',
          permissionId: 'perm',
          shellId: 'sh',
          inboxId: 'in',
          formId: 'f',
          binaryPath: null,
          workspace: '/workspace',
          parentId: 'root',
          title: 'Title',
          agent: 'build',
          model: null,
          text: 'hello',
          name: 'cmd',
          command: 'ls',
          query: 'file',
          keys: 'x',
        },
        deps
      );
      expect(result).toBeDefined();
      if (command.startsWith('agent_')) {
        expect(calls.length).toBe(1);
      }
    }
  });

  it('routes host dialog, settings, center, and prompt requests', async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const deps = createDeps(calls);
    let settingsOpened = false;
    let centerTab = '';
    deps.openSettings = async () => {
      settingsOpened = true;
    };
    deps.openCenter = async (tab) => {
      centerTab = tab ?? '';
    };
    expect(await handleRpcRequest('host_open_dialog', { multiple: true }, deps)).toEqual(['/tmp/file']);
    await handleRpcRequest('host_open_settings', {}, deps);
    await handleRpcRequest('host_open_center', { tab: 'models' }, deps);
    expect(settingsOpened).toBe(true);
    expect(centerTab).toBe('models');
    expect(await handleRpcRequest('host_confirm', { message: 'Delete?' }, deps)).toBe(true);
    expect(await handleRpcRequest('host_input', { prompt: 'Name' }, deps)).toBe('value');
    await expect(handleRpcRequest('unknown_method', {}, deps)).rejects.toThrow('Unknown host method');
  });
});
