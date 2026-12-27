import * as fs from 'fs';
import * as path from 'path';

let hooksInstalled = false;

function exportableNames(api: object): string[] {
  return Object.keys(api).filter(
    (name) =>
      name !== 'default' &&
      /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
  );
}

function moduleSource(names: string[]): string {
  const lines = ['const api = globalThis.__mrcodeVscodeApi;'];
  for (const name of names) {
    lines.push(`export const ${name} = api[${JSON.stringify(name)}];`);
  }
  lines.push('export default api;');
  return lines.join('\n');
}

export function installVscodeEsmHook(api: object): void {
  (globalThis as any).__mrcodeVscodeApi = api;
  if (hooksInstalled) return;
  try {
    const moduleApi = require('module') as any;
    if (typeof moduleApi.registerHooks !== 'function') return;
    const names = exportableNames(api);
    const source = moduleSource(names);
    moduleApi.registerHooks({
      resolve(
        specifier: string,
        context: unknown,
        nextResolve: (specifier: string, context: unknown) => unknown
      ) {
        if (specifier === 'vscode') {
          return { url: 'mrcode:vscode', shortCircuit: true };
        }
        return nextResolve(specifier, context);
      },
      load(
        url: string,
        context: unknown,
        nextLoad: (url: string, context: unknown) => unknown
      ) {
        if (url === 'mrcode:vscode') {
          return { format: 'module', source, shortCircuit: true };
        }
        return nextLoad(url, context);
      },
    });
    hooksInstalled = true;
  } catch {
    // Older Node versions fall back to the generated node_modules package.
  }
}

export function ensureEsmVscodePackage(extensionsDir: string, api: object): void {
  if (hooksInstalled) return;
  try {
    const packageDir = path.join(extensionsDir, 'node_modules', 'vscode');
    if (!fs.existsSync(packageDir)) {
      fs.mkdirSync(packageDir, { recursive: true });
    }
    const names = exportableNames(api);
    const packageJson = {
      name: 'vscode',
      version: '1.110.0',
      type: 'module',
      main: './index.mjs',
      exports: {
        '.': './index.mjs',
        './package.json': './package.json',
      },
    };
    fs.writeFileSync(
      path.join(packageDir, 'package.json'),
      JSON.stringify(packageJson, null, 2)
    );
    fs.writeFileSync(path.join(packageDir, 'index.mjs'), moduleSource(names));
  } catch {
    // Best-effort fallback for environments without module.registerHooks.
  }
}
