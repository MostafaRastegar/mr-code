import { spawn, spawnSync } from 'node:child_process';
import * as vscode from 'vscode';
import { shellJoin } from '../util';

interface Emulator {
  bin: string;
  args: (shell: string, script: string) => string[];
}

const LINUX_EMULATORS: Emulator[] = [
  { bin: 'x-terminal-emulator', args: (shell, script) => ['-e', shell, '-lc', script] },
  { bin: 'gnome-terminal', args: (shell, script) => ['--', shell, '-lc', script] },
  { bin: 'konsole', args: (shell, script) => ['-e', shell, '-lc', script] },
  { bin: 'xfce4-terminal', args: (shell, script) => ['-x', shell, '-lc', script] },
  { bin: 'alacritty', args: (shell, script) => ['-e', shell, '-lc', script] },
  { bin: 'kitty', args: (shell, script) => [shell, '-lc', script] },
  { bin: 'xterm', args: (shell, script) => ['-e', shell, '-lc', script] },
];

function findOnPath(bin: string): string | null {
  if (bin.includes('/') || bin.includes('\\')) return bin;
  const checker = process.platform === 'win32' ? 'where' : 'which';
  try {
    const result = spawnSync(checker, [bin], { encoding: 'utf8', timeout: 3000 });
    if (result.status !== 0) return null;
    const first = String(result.stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    return first ?? null;
  } catch {
    return null;
  }
}

function detachedSpawn(command: string, args: string[], cwd?: string): void {
  const child = spawn(command, args, {
    cwd,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}

export async function openExternalTerminal(
  title: string,
  command: string[],
  cwd?: string
): Promise<boolean> {
  if (command.length > 0 && typeof vscode.window.createTerminal === 'function') {
    try {
      const [shellPath, ...shellArgs] = command;
      const terminal = vscode.window.createTerminal({
        name: title,
        cwd,
        shellPath,
        shellArgs,
      });
      terminal.show();
      return true;
    } catch {
      // Fall back to an external terminal emulator.
    }
  }
  const envTerminal = process.env.TERMINAL;
  const script = `${shellJoin(command[0], command.slice(1))}${cwd ? `; cd ${JSON.stringify(cwd)}` : ''}`;

  if (process.platform === 'linux') {
    const candidates: Emulator[] = [];
    if (envTerminal) {
      candidates.push({ bin: envTerminal, args: (shell, cmd) => ['-e', shell, '-lc', cmd] });
    }
    candidates.push(...LINUX_EMULATORS);
    const shell = findOnPath('bash') ?? '/bin/sh';
    for (const emulator of candidates) {
      const resolved = findOnPath(emulator.bin);
      if (!resolved) continue;
      try {
        detachedSpawn(resolved, emulator.args(shell, script), cwd);
        return true;
      } catch {
        // try the next emulator
      }
    }
  } else if (process.platform === 'darwin') {
    const escaped = script.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    try {
      detachedSpawn(
        'osascript',
        ['-e', `tell application "Terminal" to do script "${escaped}"`, '-e', 'tell application "Terminal" to activate'],
        cwd
      );
      return true;
    } catch {
      // fall through
    }
  } else if (process.platform === 'win32') {
    try {
      detachedSpawn('cmd.exe', ['/c', 'start', `"${title}"`, 'cmd.exe', '/k', script], cwd);
      return true;
    } catch {
      // fall through
    }
  }

  try {
    await vscode.env.clipboard.writeText(shellJoin(command[0], command.slice(1)));
    vscode.window.showWarningMessage(
      'No terminal emulator was found. The command was copied to the clipboard so you can run it manually.'
    );
  } catch {
    vscode.window.showWarningMessage('No terminal emulator was found.');
  }
  return false;
}

export async function openExternalUrl(url: string): Promise<void> {
  await vscode.env.openExternal(vscode.Uri.parse(url));
}
