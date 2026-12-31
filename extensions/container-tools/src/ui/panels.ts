import { randomBytes } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import * as vscode from 'vscode';
import { getContainerCommand, spawnCommand, spawnCompose } from '../docker/client';
import { escapeHtml } from '../util';

const PANEL_STYLES = `
  :root { color-scheme: dark; }
  body {
    margin: 0;
    padding: 0;
    font-family: var(--vscode-editor-font-family, 'Droid Sans Mono', ui-monospace, monospace);
    font-size: 12.5px;
    color: var(--vscode-editor-foreground, #e7ebf1);
    background: var(--vscode-editor-background, #0f1318);
    display: flex;
    flex-direction: column;
    height: 100vh;
  }
  .toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--vscode-panel-border, #2a323e);
    background: var(--vscode-sideBar-background, #151a21);
    flex: 0 0 auto;
  }
  .toolbar .title { font-weight: 600; margin-right: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button {
    background: var(--vscode-button-secondaryBackground, rgba(148, 163, 184, 0.12));
    color: var(--vscode-button-secondaryForeground, #e7ebf1);
    border: 1px solid var(--vscode-panel-border, #2a323e);
    border-radius: 4px;
    padding: 3px 9px;
    font-size: 11px;
    cursor: pointer;
  }
  button:hover { background: rgba(148, 163, 184, 0.22); }
  button.danger { color: #fb7185; }
  pre {
    margin: 0;
    padding: 10px 12px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
    flex: 1 1 auto;
    line-height: 1.45;
  }
  #status { padding: 4px 12px; font-size: 11px; opacity: 0.7; border-top: 1px solid var(--vscode-panel-border, #2a323e); }
  iframe { border: 0; width: 100%; height: 100%; flex: 1 1 auto; background: #fff; }
  .browser-wrap { display: flex; flex-direction: column; height: 100vh; }
  .url { font-size: 11px; opacity: 0.75; margin-right: 8px; }
`;

function shellHtml(title: string, body: string, script: string, nonce: string, extraCsp = ''): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; ${extraCsp}" />
  <style>${PANEL_STYLES}</style>
</head>
<body>
${body}
<script nonce="${nonce}">${script}</script>
</body>
</html>`;
}

function nonceValue(): string {
  return randomBytes(16).toString('base64');
}

export class StreamPanel implements vscode.Disposable {
  private process: ChildProcess | null = null;
  private buffer = '';
  private statusText = '';
  private ready = false;
  private disposed = false;

  constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly command: () => ChildProcess
  ) {
    panel.webview.onDidReceiveMessage((message) => {
      if (!message || typeof message !== 'object') return;
      if (message.type === 'ready') {
        this.ready = true;
        this.post({ type: 'clear' });
        if (this.buffer) this.post({ type: 'append', text: this.buffer });
        this.post({ type: 'status', text: this.statusText });
      } else if (message.type === 'stop') {
        this.stopProcess();
      } else if (message.type === 'restart') {
        this.restart();
      } else if (message.type === 'copy') {
        void vscode.env.clipboard.writeText(this.buffer);
      }
    });
    panel.onDidDispose(() => {
      this.disposed = true;
      this.stopProcess();
    });
  }

  start(): void {
    if (this.disposed) return;
    this.stopProcess();
    this.buffer = '';
    this.post({ type: 'clear' });
    this.postStatus('Running...');
    try {
      const child = this.command();
      this.process = child;
      child.stdout?.on('data', (data: Buffer) => this.append(data.toString('utf8')));
      child.stderr?.on('data', (data: Buffer) => this.append(data.toString('utf8')));
      child.on('error', (error) => {
        this.append(`\n[error] ${error.message}\n`);
        this.postStatus('Failed');
      });
      child.on('close', (code) => {
        if (this.process === child) this.process = null;
        this.postStatus(code === 0 ? 'Finished' : `Finished with exit code ${code}`);
      });
    } catch (error) {
      this.append(`[error] ${error instanceof Error ? error.message : String(error)}\n`);
      this.postStatus('Failed');
    }
  }

  restart(): void {
    this.start();
  }

  stopProcess(): void {
    const child = this.process;
    this.process = null;
    if (child && !child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
  }

  append(chunk: string): void {
    if (this.disposed) return;
    this.buffer += chunk;
    if (this.buffer.length > 2_000_000) {
      this.buffer = this.buffer.slice(this.buffer.length - 1_500_000);
    }
    this.post({ type: 'append', text: chunk });
  }

  private postStatus(text: string): void {
    this.statusText = text;
    this.post({ type: 'status', text });
  }

  private post(message: unknown): void {
    if (this.disposed) return;
    if (message && typeof message === 'object' && (message as { type?: string }).type === 'status') {
      this.statusText = String((message as { text?: string }).text ?? '');
    }
    if (!this.ready) return;
    void Promise.resolve(this.panel.webview.postMessage(message)).catch(() => {});
  }

  dispose(): void {
    this.disposed = true;
    this.stopProcess();
    try {
      this.panel.dispose();
    } catch {
      // ignore
    }
  }
}

export class ContainerPanels implements vscode.Disposable {
  private readonly panels = new Map<string, vscode.WebviewPanel | StreamPanel>();

  private makePanel(key: string, title: string, preserveFocus = true): vscode.WebviewPanel {
    const existing = this.panels.get(key);
    if (existing) {
      if ('reveal' in existing && typeof existing.reveal === 'function') {
        existing.reveal(vscode.ViewColumn.Active, preserveFocus);
        return existing;
      }
      existing.dispose();
      this.panels.delete(key);
    }
    const panel = vscode.window.createWebviewPanel(
      `containers.${key}`,
      title,
      { viewColumn: vscode.ViewColumn.Active, preserveFocus },
      { enableScripts: true, retainContextWhenHidden: true }
    );
    this.panels.set(key, panel);
    panel.onDidDispose(() => {
      if (this.panels.get(key) === panel) this.panels.delete(key);
    });
    return panel;
  }

  showText(key: string, title: string, content: string): void {
    const panel = this.makePanel(key, title);
    const nonce = nonceValue();
    const body = `<div class="toolbar"><span class="title">${escapeHtml(title)}</span><button id="copy">Copy</button></div><pre id="content">${escapeHtml(content)}</pre>`;
    const script = `const vscode = acquireVsCodeApi();
      document.getElementById('copy').addEventListener('click', () => vscode.postMessage({ type: 'copy' }));
    `;
    this.textBuffers.set(key, content);
    panel.webview.html = shellHtml(title, body, script, nonce);
    const subscription = panel.webview.onDidReceiveMessage((message) => {
      if (message && typeof message === 'object' && message.type === 'copy') {
        const latest = this.textBuffers.get(key) ?? content;
        void vscode.env.clipboard.writeText(latest);
      }
    });
    panel.onDidDispose(() => subscription.dispose());
  }

  private readonly textBuffers = new Map<string, string>();

  showStream(
    key: string,
    title: string,
    commandFactory: () => ChildProcess,
    options: { autoRestart?: boolean } = {}
  ): StreamPanel {
    const panel = this.makePanel(key, title);
    const nonce = nonceValue();
    const body = `<div class="toolbar">
      <span class="title">${escapeHtml(title)}</span>
      <button id="restart">Restart</button>
      <button id="copy">Copy</button>
      <button id="stop" class="danger">Stop</button>
    </div>
    <pre id="content"></pre>
    <div id="status">Starting...</div>`;
    const script = `const vscode = acquireVsCodeApi();
      const content = document.getElementById('content');
      const status = document.getElementById('status');
      document.getElementById('stop').addEventListener('click', () => vscode.postMessage({ type: 'stop' }));
      document.getElementById('restart').addEventListener('click', () => vscode.postMessage({ type: 'restart' }));
      document.getElementById('copy').addEventListener('click', () => vscode.postMessage({ type: 'copy' }));
      window.addEventListener('message', (event) => {
        const message = event.data;
        if (!message || typeof message !== 'object') return;
        if (message.type === 'append') {
          content.textContent += message.text || '';
          content.scrollTop = content.scrollHeight;
        } else if (message.type === 'clear') {
          content.textContent = '';
        } else if (message.type === 'status') {
          status.textContent = message.text || '';
        }
      });
      vscode.postMessage({ type: 'ready' });
    `;
    const stream = new StreamPanel(panel, commandFactory);
    panel.webview.html = shellHtml(title, body, script, nonce);
    this.panels.set(key, stream);
    panel.onDidDispose(() => {
      if (this.panels.get(key) === stream) this.panels.delete(key);
    });
    stream.start();
    return stream;
  }

  logsForContainer(id: string, name: string): StreamPanel {
    return this.showStream(
      `logs:${id}`,
      `Logs: ${name}`,
      () => spawnCommand(getContainerCommand(), ['logs', '-f', '--tail', '300', id], { onData: () => {} })
    );
  }

  logsForCompose(configFiles: string[], project: string, services: string[] = []): StreamPanel {
    const args = ['-p', project];
    for (const file of configFiles) args.push('-f', file);
    args.push('logs', '-f', '--tail', '300', ...services);
    return this.showStream(`logs:compose:${project}`, `Compose Logs: ${project}`, () =>
      spawnCompose(args, { onData: () => {} })
    );
  }

  openBrowser(port: number, preferExternal: boolean): void {
    const url = `http://localhost:${port}`;
    if (preferExternal) {
      void vscode.env.openExternal(vscode.Uri.parse(url));
      return;
    }
    const panel = this.makePanel(`browser:${port}`, `Browser: localhost:${port}`);
    const nonce = nonceValue();
    const body = `<div class="browser-wrap">
      <div class="toolbar">
        <span class="title">${escapeHtml(url)}</span>
        <button id="reload">Reload</button>
        <button id="external">Open External</button>
      </div>
      <iframe id="frame" src="${escapeHtml(url)}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"></iframe>
    </div>`;
    const script = `const vscode = acquireVsCodeApi();
      document.getElementById('reload').addEventListener('click', () => {
        const frame = document.getElementById('frame');
        frame.src = frame.src;
      });
      document.getElementById('external').addEventListener('click', () => vscode.postMessage({ type: 'external' }));
    `;
    panel.webview.html = shellHtml(
      `Browser: localhost:${port}`,
      body,
      script,
      nonce,
      "frame-src http://localhost:* http://127.0.0.1:* https:;"
    );
    const subscription = panel.webview.onDidReceiveMessage((message) => {
      if (message && typeof message === 'object' && message.type === 'external') {
        void vscode.env.openExternal(vscode.Uri.parse(url));
      }
    });
    panel.onDidDispose(() => subscription.dispose());
  }

  dispose(): void {
    for (const entry of this.panels.values()) {
      try {
        if ('kill' in entry || 'start' in entry) {
          (entry as StreamPanel).dispose();
        } else {
          (entry as vscode.WebviewPanel).dispose();
        }
      } catch {
        // ignore
      }
    }
    this.panels.clear();
    this.textBuffers.clear();
  }
}
