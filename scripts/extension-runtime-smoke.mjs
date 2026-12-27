#!/usr/bin/env node
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { ExtensionManager } = require(path.join(root, 'extension-host/dist/extensions/manager.js'));

function parseArgs(argv) {
  const args = { extensions: [], activate: [], verbose: false };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === '--extension' && argv[i + 1]) {
      const spec = argv[++i];
      const sep = spec.indexOf('=');
      if (sep > 0) args.extensions.push({ id: spec.slice(0, sep), dir: spec.slice(sep + 1) });
    } else if (value === '--activate' && argv[i + 1]) {
      args.activate.push(...argv[++i].split(',').filter(Boolean));
    } else if (value === '--verbose') {
      args.verbose = true;
    }
  }
  if (args.activate.length === 0) args.activate = args.extensions.map((item) => item.id);
  return args;
}

function collectDefaults(pkg) {
  const defaults = {};
  const config = pkg.contributes && pkg.contributes.configuration;
  const entries = Array.isArray(config) ? config : config ? [config] : [];
  for (const entry of entries) {
    for (const [key, prop] of Object.entries((entry && entry.properties) || {})) {
      if (prop && prop.default !== undefined && prop.default !== null) defaults[key] = prop.default;
    }
  }
  return defaults;
}

function decodeFileUri(uri) {
  let value = String(uri || '');
  if (value.startsWith('file://')) value = value.slice('file://'.length);
  try {
    value = decodeURIComponent(value);
  } catch {
    return value;
  }
  return value;
}

class FakeBridge extends EventEmitter {
  constructor(extensionsDir, storageDir, workspaceDir, defaults, enabledIds, verbose) {
    super();
    this.extensionsDir = extensionsDir;
    this.storageDir = storageDir;
    this.workspaceDir = workspaceDir;
    this.defaults = defaults;
    this.enabledIds = enabledIds;
    this.verbose = verbose;
  }

  async send(type, payload) {
    if (this.verbose && type === 'output-channel-append') {
      process.stderr.write(`[${payload?.channel}] ${String(payload?.value || '').trimEnd()}\n`);
    }
    return { success: true };
  }

  async request(type, payload = {}) {
    switch (type) {
      case 'get-extensions-dir':
        return this.extensionsDir;
      case 'get-enabled-extensions':
        return this.enabledIds;
      case 'get-extension-storage': {
        const id = payload.extensionId;
        const base = path.join(this.storageDir, id);
        const globalDir = path.join(base, 'global');
        const workspaceDir = path.join(base, 'workspace');
        const logsDir = path.join(base, 'logs');
        for (const dir of [globalDir, workspaceDir, logsDir]) fs.mkdirSync(dir, { recursive: true });
        return { global: globalDir, workspace: workspaceDir, logs: logsDir };
      }
      case 'workspace-get-folders':
        return [this.workspaceDir];
      case 'workspace-get-configuration':
        return {
          config: {},
          flat: { defaults: this.defaults, global: {}, workspace: {}, effective: this.defaults },
        };
      case 'workspace-find-files':
        return { files: [] };
      case 'workspace-get-open-documents':
        return { documents: [], activeEditor: null };
      case 'fsStat': {
        const filePath = decodeFileUri(payload.uri);
        try {
          const stat = fs.statSync(filePath);
          return {
            stat: {
              type: stat.isDirectory() ? 2 : stat.isFile() ? 1 : 64,
              ctime: stat.ctimeMs,
              mtime: stat.mtimeMs,
              size: stat.size,
            },
          };
        } catch (error) {
          throw new Error(`EntryNotFound: ${error.message}`);
        }
      }
      case 'fsReadFile': {
        const filePath = decodeFileUri(payload.uri);
        try {
          return { data: Array.from(fs.readFileSync(filePath)) };
        } catch (error) {
          throw new Error(`EntryNotFound: ${error.message}`);
        }
      }
      case 'fsReadDirectory': {
        const filePath = decodeFileUri(payload.uri);
        try {
          const entries = fs.readdirSync(filePath, { withFileTypes: true }).map((entry) => [
            entry.name,
            entry.isDirectory() ? 2 : entry.isFile() ? 1 : 64,
          ]);
          return { entries };
        } catch (error) {
          throw new Error(`EntryNotFound: ${error.message}`);
        }
      }
      case 'openTextDocument': {
        const filePath = decodeFileUri(payload.path);
        const text = fs.readFileSync(filePath, 'utf8');
        return {
          uri: filePath,
          text,
          languageId: 'plaintext',
          version: 1,
          isDirty: false,
          eol: text.includes('\r\n') ? 2 : 1,
        };
      }
      case 'workspace-register-watcher':
      case 'workspace-unregister-watcher':
        return { success: true };
      case 'window-show-quick-pick':
        return { selected: null };
      case 'window-show-input-box':
        return { value: null };
      case 'window-show-open-dialog':
      case 'window-show-save-dialog':
        return null;
      case 'executeCommandRequest':
        return { success: false, error: `Command not found: ${payload.command}` };
      default:
        return { success: true };
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.extensions.length === 0) {
    console.error('Usage: node scripts/extension-runtime-smoke.mjs --extension <id>=<extension-dir> [--activate <id,...>] [--verbose]');
    process.exit(2);
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mrcode-runtime-smoke-'));
  const extensionsDir = path.join(temp, 'extensions');
  const storageDir = path.join(temp, 'storage');
  const workspaceDir = path.join(temp, 'workspace');
  fs.mkdirSync(extensionsDir, { recursive: true });
  fs.mkdirSync(storageDir, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.writeFileSync(path.join(workspaceDir, 'index.html'), '<html><body>smoke</body></html>');

  const defaults = {};
  for (const { id, dir } of args.extensions) {
    const absolute = path.resolve(dir);
    const target = path.join(extensionsDir, id);
    if (!fs.existsSync(target)) fs.symlinkSync(absolute, target, 'dir');
    try {
      Object.assign(defaults, collectDefaults(JSON.parse(fs.readFileSync(path.join(absolute, 'package.json'), 'utf8'))));
    } catch {}
  }
  const bridge = new FakeBridge(extensionsDir, storageDir, workspaceDir, defaults, args.activate, args.verbose);
  const manager = new ExtensionManager(bridge);
  const results = [];
  for (const id of args.activate) {
    try {
      const exports = await manager.activateExtension(id);
      const state = manager.getExtension(id)?.state;
      console.log(`ACTIVATION_OK ${id} state=${state} exports=${Object.keys(exports || {}).slice(0, 12).join(',')}`);
      results.push({ id, ok: true });
    } catch (error) {
      console.log(`ACTIVATION_FAILED ${id} ${error && error.stack ? error.stack : error}`);
      results.push({ id, ok: false });
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 500));
  try {
    await manager.deactivateAll();
  } catch {}
  try {
    fs.rmSync(temp, { recursive: true, force: true });
  } catch {}
  const failed = results.filter((result) => !result.ok);
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
