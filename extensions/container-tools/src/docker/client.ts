import { execFile, spawn, type ChildProcess } from 'node:child_process';
import * as vscode from 'vscode';
import { splitCommand } from '../util';

export class CommandError extends Error {
  constructor(
    message: string,
    public readonly stdout = '',
    public readonly stderr = '',
    public readonly exitCode: number | null = null
  ) {
    super(message);
    this.name = 'CommandError';
  }
}

export interface ExecOptions {
  timeout?: number;
  cwd?: string;
  input?: string;
  env?: NodeJS.ProcessEnv;
}

export interface StreamOptions {
  cwd?: string;
  onData: (chunk: string) => void;
  onExit?: (code: number | null, error?: Error) => void;
  env?: NodeJS.ProcessEnv;
}

function configString(key: string, fallback: string): string {
  try {
    const value = vscode.workspace.getConfiguration('containers').get<string>(key, fallback);
    const trimmed = (value ?? '').trim();
    return trimmed || fallback;
  } catch {
    return fallback;
  }
}

export function getContainerCommand(): string[] {
  const parts = splitCommand(configString('containerClient', 'docker'));
  return parts.length > 0 ? parts : ['docker'];
}

export function getOrchestratorCommand(): string[] {
  const parts = splitCommand(configString('orchestratorClient', 'docker compose'));
  return parts.length > 0 ? parts : ['docker', 'compose'];
}

export function execCommand(
  command: string[],
  args: string[],
  options: ExecOptions = {}
): Promise<string> {
  const [exe, ...prefix] = command;
  const timeout = options.timeout ?? 120000;
  return new Promise((resolve, reject) => {
    const child = execFile(
      exe,
      [...prefix, ...args],
      {
        cwd: options.cwd,
        env: { ...process.env, ...(options.env ?? {}) },
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const out = String(stdout ?? '');
        const err = String(stderr ?? '');
        if (error) {
          const code =
            typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === 'number'
              ? ((error as unknown as { code: number }).code)
              : null;
          const message = (err.trim() || (error as Error).message || out.trim()).replace(
            /^Command failed:[^\n]*\n?/,
            ''
          );
          reject(
            new CommandError(
              message || `Command failed: ${exe} ${[...prefix, ...args].join(' ')}`,
              out,
              err,
              code
            )
          );
          return;
        }
        resolve(out);
      }
    );
    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    } else {
      child.stdin?.end();
    }
  });
}

export function execContainer(args: string[], options: ExecOptions = {}): Promise<string> {
  return execCommand(getContainerCommand(), args, options);
}

export function execCompose(args: string[], options: ExecOptions = {}): Promise<string> {
  return execCommand(getOrchestratorCommand(), args, options);
}

export function spawnCommand(
  command: string[],
  args: string[],
  options: StreamOptions
): ChildProcess {
  const [exe, ...prefix] = command;
  const child = spawn(exe, [...prefix, ...args], {
    cwd: options.cwd,
    env: { ...process.env, ...(options.env ?? {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let settled = false;
  const finish = (code: number | null, error?: Error) => {
    if (settled) return;
    settled = true;
    options.onExit?.(code, error);
  };
  child.stdout?.on('data', (data: Buffer) => options.onData(data.toString('utf8')));
  child.stderr?.on('data', (data: Buffer) => options.onData(data.toString('utf8')));
  child.on('error', (error) => finish(null, error));
  child.on('close', (code) => finish(code));
  return child;
}

export function spawnContainer(args: string[], options: StreamOptions): ChildProcess {
  return spawnCommand(getContainerCommand(), args, options);
}

export function spawnCompose(args: string[], options: StreamOptions): ChildProcess {
  return spawnCommand(getOrchestratorCommand(), args, options);
}

export async function streamContainerOutput(
  args: string[],
  onData: (chunk: string) => void,
  options: { cwd?: string } = {}
): Promise<string> {
  let output = '';
  return new Promise<string>((resolve, reject) => {
    spawnContainer(args, {
      cwd: options.cwd,
      onData: (chunk) => {
        output += chunk;
        onData(chunk);
      },
      onExit: (code, error) => {
        if (error) {
          reject(error);
        } else if (code !== 0) {
          reject(new CommandError(output.trim() || `Command exited with code ${code}`, output));
        } else {
          resolve(output);
        }
      },
    });
  });
}

export async function streamComposeOutput(
  args: string[],
  onData: (chunk: string) => void,
  options: { cwd?: string } = {}
): Promise<string> {
  let output = '';
  return new Promise<string>((resolve, reject) => {
    spawnCompose(args, {
      cwd: options.cwd,
      onData: (chunk) => {
        output += chunk;
        onData(chunk);
      },
      onExit: (code, error) => {
        if (error) {
          reject(error);
        } else if (code !== 0) {
          reject(new CommandError(output.trim() || `Command exited with code ${code}`, output));
        } else {
          resolve(output);
        }
      },
    });
  });
}
