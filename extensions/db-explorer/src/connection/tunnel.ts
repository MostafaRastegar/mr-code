import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { homedir } from 'node:os';
import type { SshConfig } from '../../shared/types';
import { errorMessage } from '../drivers/utils';

export interface TunnelHandle {
  host: string;
  port: number;
  close(): Promise<void>;
}

function expandHome(value: string): string {
  if (value === '~') return homedir();
  if (value.startsWith('~/')) return `${homedir()}/${value.slice(2)}`;
  return value;
}

function reservePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        const port = address.port;
        server.close(() => resolve(port));
      } else {
        server.close();
        reject(new Error('Could not allocate a local tunnel port'));
      }
    });
  });
}

function waitForPort(port: number, child: ChildProcess, getStderr: () => string, timeoutMs = 12000): Promise<void> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    let settled = false;
    let exited = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve();
    };
    child.once('exit', (code) => {
      exited = true;
      finish(new Error(`SSH tunnel exited with code ${code ?? 'unknown'}${getStderr() ? `: ${getStderr().trim()}` : ''}`));
    });
    child.once('error', (error) => finish(new Error(`Failed to start ssh: ${errorMessage(error)}`)));
    const attempt = () => {
      if (settled) return;
      if (exited) return;
      if (Date.now() - started > timeoutMs) {
        finish(new Error(`SSH tunnel did not open within ${timeoutMs}ms${getStderr() ? `: ${getStderr().trim()}` : ''}`));
        return;
      }
      const socket = connect({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.destroy();
        finish();
      });
      socket.once('error', () => {
        socket.destroy();
        setTimeout(attempt, 150);
      });
    };
    attempt();
  });
}

export async function openTunnel(ssh: SshConfig, targetHost: string, targetPort: number): Promise<TunnelHandle> {
  const localPort = await reservePort();
  const args: string[] = ['-N', '-L', `127.0.0.1:${localPort}:${targetHost}:${targetPort}`, '-o', 'ExitOnForwardFailure=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new'];
  if (ssh.port) args.push('-p', String(ssh.port));
  if (ssh.keyPath) args.push('-i', expandHome(ssh.keyPath));
  args.push(`${ssh.user}@${ssh.host}`);
  const child = spawn('ssh', args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    if (stderr.length < 4000) stderr += chunk.toString('utf8');
  });
  try {
    await waitForPort(localPort, child, () => stderr);
  } catch (error) {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
    throw error;
  }
  let closed = false;
  return {
    host: '127.0.0.1',
    port: localPort,
    async close() {
      if (closed) return;
      closed = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 1500);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}
