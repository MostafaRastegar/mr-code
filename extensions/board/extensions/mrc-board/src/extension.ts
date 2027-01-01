import * as vscode from "vscode";
import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as net from "node:net";
import * as http from "node:http";

const NAME = "mrc-board";
const DEFAULT_PORT = 47123;

function isMRCodeHost(): boolean {
  return vscode.env?.appName === "MRCode";
}

type Runtime = {
  workspace: string;
  dataDir: string;
  dbPath: string;
  port: number;
  host: string;
  url: string;
  child: ChildProcess;
};

let extensionPath = "";
let runtime: Runtime | undefined;
let output: vscode.OutputChannel;
let statusBar: vscode.StatusBarItem;
let view: vscode.WebviewView | undefined;
let panel: vscode.WebviewPanel | undefined;
let lastHtml = "";

function log(line: string) {
  output?.appendLine(`[${new Date().toLocaleTimeString()}] ${line}`);
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------ workspace ------------------------------ */

function workspaceFolder(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function boardPaths(ws: string) {
  const dataDir = path.join(ws, ".opencode", NAME);
  return { dataDir, dbPath: path.join(dataDir, "board.db") };
}

/* ------------------------------- network ------------------------------- */

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, "127.0.0.1");
  });
}

async function findPort(preferred: number): Promise<number> {
  const start = Number.isFinite(preferred) && preferred > 0 ? Math.floor(preferred) : DEFAULT_PORT;
  for (let port = start; port < start + 40; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error(`No free port found near ${start}`);
}

function httpReady(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

async function waitForServer(url: string, child: ChildProcess, timeoutMs = 30000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Board server exited early (code ${child.exitCode})`);
    if (await httpReady(`${url}/api/boards`)) return;
    await sleep(250);
  }
  throw new Error("Timed out waiting for the board server");
}

/* ------------------------------- server -------------------------------- */

async function startServer(ws: string): Promise<Runtime> {
  const cfg = vscode.workspace.getConfiguration(NAME);
  const network = cfg.get<string>("network", "loopback");
  const host = network === "lan" ? "0.0.0.0" : "127.0.0.1";
  const { dataDir, dbPath } = boardPaths(ws);
  fs.mkdirSync(dataDir, { recursive: true });

  const port = await findPort(cfg.get<number>("port", DEFAULT_PORT));
  const url = `http://127.0.0.1:${port}`;

  const serverDir = path.join(extensionPath, "server");
  const serverJs = path.join(serverDir, "server.js");
  if (!fs.existsSync(serverJs)) {
    throw new Error(`Bundled board server missing at ${serverJs}. Run "node build.mjs" in extensions/${NAME} first.`);
  }

  log(`starting server on ${host}:${port} (db: ${dbPath})`);
  const child = spawn(process.execPath, [serverJs], {
    cwd: serverDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      PORT: String(port),
      HOSTNAME: host,
      MRC_BOARD_DB_PATH: dbPath,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk: Buffer) => log(`server: ${chunk.toString().trimEnd()}`));
  child.stderr?.on("data", (chunk: Buffer) => log(`server: ${chunk.toString().trimEnd()}`));
  child.on("exit", (code) => log(`server exited (${code})`));

  await waitForServer(url, child);
  log(`server ready at ${url}`);
  return { workspace: ws, dataDir, dbPath, port, host, url, child };
}

function stopServer(): void {
  if (runtime?.child && runtime.child.exitCode === null) {
    runtime.child.kill();
  }
  runtime = undefined;
}

async function ensureServer(): Promise<Runtime | undefined> {
  const ws = workspaceFolder();
  if (!ws) return undefined;
  if (runtime && runtime.workspace === ws && runtime.child.exitCode === null) return runtime;

  stopServer();
  runtime = await startServer(ws);
  updateStatusBar();
  void applyWebviews();
  return runtime;
}

/* ------------------------------ auto setup ----------------------------- */

function stripJsonc(input: string): string {
  let out = "";
  let inString = false;
  let inLine = false;
  let inBlock = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];
    if (inLine) {
      if (ch === "\n") {
        inLine = false;
        out += ch;
      }
      continue;
    }
    if (inBlock) {
      if (ch === "*" && next === "/") {
        inBlock = false;
        i++;
      }
      continue;
    }
    if (inString) {
      out += ch;
      if (ch === "\\") {
        out += next ?? "";
        i++;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      inLine = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlock = true;
      i++;
      continue;
    }
    out += ch;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function mcpEntry(ws: string, dbPath: string) {
  return {
    type: "local",
    command: [process.execPath, path.join(extensionPath, "mcp", `${NAME}-mcp.mjs`)],
    cwd: ws,
    environment: {
      ELECTRON_RUN_AS_NODE: "1",
      MRC_BOARD_DB_PATH: dbPath,
    },
  };
}

function writeAgentConfig(ws: string, dbPath: string): { file: string; changed: boolean } {
  const candidates = [
    path.join(ws, "opencode.jsonc"),
    path.join(ws, "opencode.json"),
    path.join(ws, ".opencode", "opencode.jsonc"),
    path.join(ws, ".opencode", "opencode.json"),
  ];
  const existing = candidates.find((file) => fs.existsSync(file));
  const file = existing ?? path.join(ws, ".opencode", "opencode.json");

  let parsed: Record<string, unknown> = {};
  if (existing) {
    try {
      const raw = fs.readFileSync(existing, "utf8");
      const value: unknown = JSON.parse(stripJsonc(raw));
      if (value && typeof value === "object" && !Array.isArray(value)) {
        parsed = value as Record<string, unknown>;
      }
    } catch (error) {
      log(`could not parse ${existing}: ${String(error)}`);
      return { file, changed: false };
    }
  }

  const entry = mcpEntry(ws, dbPath);
  const mcp = parsed.mcp && typeof parsed.mcp === "object" ? { ...(parsed.mcp as Record<string, unknown>) } : {};
  const servers =
    mcp.servers && typeof mcp.servers === "object" ? { ...(mcp.servers as Record<string, unknown>) } : {};

  if (JSON.stringify(servers[NAME]) === JSON.stringify(entry)) {
    return { file, changed: false };
  }

  servers[NAME] = entry;
  mcp.servers = servers;
  parsed.mcp = mcp;

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
  return { file, changed: true };
}

function writeAgentSkill(ws: string): { file: string; changed: boolean } {
  const source = path.join(extensionPath, "skill", "SKILL.md");
  const file = path.join(ws, ".opencode", "skills", NAME, "SKILL.md");
  if (!fs.existsSync(source)) return { file, changed: false };
  const content = fs.readFileSync(source, "utf8");
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === content) {
    return { file, changed: false };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
  return { file, changed: true };
}

type SetupResult = {
  configFile: string;
  configChanged: boolean;
  skillFile: string;
  skillChanged: boolean;
};

function setupAgent(ws: string): SetupResult {
  const { dbPath } = boardPaths(ws);
  const config = writeAgentConfig(ws, dbPath);
  const skill = writeAgentSkill(ws);
  if (config.changed) log(`MCP config updated: ${config.file}`);
  if (skill.changed) log(`agent skill updated: ${skill.file}`);
  return {
    configFile: config.file,
    configChanged: config.changed,
    skillFile: skill.file,
    skillChanged: skill.changed,
  };
}

/* ------------------------------- webviews ------------------------------ */

function boardHtml(url: string): string {
  const origin = new URL(url).origin;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline';">
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #fff1f7; }
  iframe { display: block; width: 100%; height: 100%; border: 0; }
</style>
</head>
<body><iframe src="${origin}" allow="clipboard-read; clipboard-write"></iframe></body>
</html>`;
}

function messageHtml(message: string): string {
  const escaped = message.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<style>
  body { margin: 0; padding: 24px 16px; font-family: var(--vscode-font-family, system-ui); color: var(--vscode-foreground, #3d1b2e); background: transparent; font-size: 13px; line-height: 1.6; }
  p { margin: 0; }
</style>
</head>
<body><p>${escaped.replace(/\n/g, "<br>")}</p></body>
</html>`;
}

async function applyWebviews(): Promise<void> {
  if (!view && !panel) return;
  let html: string;
  if (!workspaceFolder()) {
    html = messageHtml("Open a folder to use mrc-board.\nThe board is stored inside the project at .opencode/mrc-board/board.db.");
  } else if (runtime) {
    html = boardHtml(runtime.url);
  } else {
    try {
      const rt = await ensureServer();
      html = rt ? boardHtml(rt.url) : messageHtml("Open a folder to use mrc-board.");
    } catch (error) {
      html = messageHtml(`mrc-board could not start.\n\n${String(error instanceof Error ? error.message : error)}\n\nSee the "mrc-board" output panel for details.`);
    }
  }
  if (html === lastHtml) return;
  lastHtml = html;
  if (view) view.webview.html = html;
  if (panel) panel.webview.html = html;
}

class BoardViewProvider implements vscode.WebviewViewProvider {
  private redirecting = false;

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = messageHtml("Opening mrc-board in an editor tab…");
    webviewView.onDidDispose(() => {
      if (view === webviewView) view = undefined;
    });

    if (isMRCodeHost()) {
      void ensureServer().catch((error) => {
        log(`webview error: ${String(error)}`);
        void applyWebviews();
      }).then(() => applyWebviews());
      return;
    }

    const openInEditorTab = () => {
      if (this.redirecting) return;
      this.redirecting = true;
      void (async () => {
        try {
          const opened = await openBoardPanel();
          if (opened) {
            await vscode.commands.executeCommand("workbench.action.closeSidebar");
          }
        } catch (error) {
          log(`redirect error: ${String(error)}`);
        } finally {
          setTimeout(() => {
            this.redirecting = false;
          }, 300);
        }
      })();
    };

    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) openInEditorTab();
    });
    openInEditorTab();
  }
}

async function openBoardPanel(): Promise<boolean> {
  try {
    const rt = await ensureServer();
    if (!rt) {
      void vscode.window.showWarningMessage("mrc-board: open a folder first — the board lives in <folder>/.opencode/mrc-board/board.db.");
      return false;
    }
    if (panel) {
      panel.reveal(panel.viewColumn ?? vscode.ViewColumn.One, false);
      await applyWebviews();
      return true;
    }
    panel = vscode.window.createWebviewPanel(`${NAME}.board`, "mrc-board", vscode.ViewColumn.One, {
      enableScripts: true,
      retainContextWhenHidden: true,
    });
    panel.webview.options = { enableScripts: true };
    panel.onDidDispose(() => {
      panel = undefined;
      lastHtml = "";
    });
    lastHtml = "";
    panel.webview.html = boardHtml(rt.url);
    lastHtml = panel.webview.html;
    return true;
  } catch (error) {
    void vscode.window.showErrorMessage(`mrc-board: ${String(error instanceof Error ? error.message : error)}`);
    return false;
  }
}

/* ------------------------------- status bar ---------------------------- */

function updateStatusBar(): void {
  if (!statusBar) return;
  if (runtime) {
    statusBar.text = `$(layout) ${NAME} :${runtime.port}`;
    statusBar.tooltip = `${runtime.url}\nClick to open the board in your browser`;
    statusBar.command = `${NAME}.openInBrowser`;
  } else {
    statusBar.text = `$(layout) ${NAME}`;
    statusBar.tooltip = "mrc-board — open a folder to start the project board";
    statusBar.command = `${NAME}.openBoard`;
  }
  statusBar.show();
}

/* -------------------------------- activate ----------------------------- */

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  extensionPath = context.extensionPath;
  output = vscode.window.createOutputChannel(NAME);
  context.subscriptions.push(output);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  context.subscriptions.push(statusBar);
  updateStatusBar();

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(`${NAME}.view`, new BoardViewProvider(), {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(`${NAME}.openBoard`, () => openBoardPanel()),
    vscode.commands.registerCommand(`${NAME}.openInBrowser`, async () => {
      try {
        const rt = await ensureServer();
        if (!rt) {
          void vscode.window.showWarningMessage("mrc-board: open a folder first.");
          return;
        }
        await vscode.env.openExternal(vscode.Uri.parse(rt.url));
      } catch (error) {
        void vscode.window.showErrorMessage(`mrc-board: ${String(error)}`);
      }
    }),
    vscode.commands.registerCommand(`${NAME}.restartServer`, async () => {
      stopServer();
      lastHtml = "";
      try {
        const rt = await ensureServer();
        if (rt) void vscode.window.showInformationMessage(`mrc-board restarted on ${rt.url}`);
      } catch (error) {
        void vscode.window.showErrorMessage(`mrc-board: ${String(error)}`);
      }
    }),
    vscode.commands.registerCommand(`${NAME}.setupAgent`, async () => {
      const ws = workspaceFolder();
      if (!ws) {
        void vscode.window.showWarningMessage("mrc-board: open a folder first.");
        return;
      }
      try {
        await ensureServer();
        const result = setupAgent(ws);
        const changed = result.configChanged || result.skillChanged;
        void vscode.window.showInformationMessage(
          changed
            ? `mrc-board: agent setup written to ${path.relative(ws, result.configFile)} — reload the window if your agent is already running.`
            : "mrc-board: agent setup is already up to date in this project."
        );
      } catch (error) {
        void vscode.window.showErrorMessage(`mrc-board: ${String(error)}`);
      }
    }),
    vscode.commands.registerCommand(`${NAME}.copyManualSetup`, async () => {
      const ws = workspaceFolder();
      if (!ws) {
        void vscode.window.showWarningMessage("mrc-board: open a folder first.");
        return;
      }
      const { dbPath } = boardPaths(ws);
      const mcpScript = path.join(extensionPath, "mcp", `${NAME}-mcp.mjs`);
      const command =
        `opencode mcp add --global --env ELECTRON_RUN_AS_NODE=1 --env MRC_BOARD_DB_PATH="${dbPath}" ` +
        `${NAME} -- "${process.execPath}" "${mcpScript}"`;
      await vscode.env.clipboard.writeText(command);
      void vscode.window.showInformationMessage(
        "mrc-board: manual MCP setup command copied — paste it in a terminal and restart your agent/editor."
      );
    })
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void handleWorkspaceChange();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(NAME)) void handleWorkspaceChange();
    })
  );

  await bootstrap();
  log(`${NAME} extension activated`);
}

async function handleWorkspaceChange(): Promise<void> {
  stopServer();
  lastHtml = "";
  await bootstrap();
}

async function bootstrap(): Promise<void> {
  const ws = workspaceFolder();
  if (!ws) {
    updateStatusBar();
    await applyWebviews();
    return;
  }
  try {
    await ensureServer();
    if (vscode.workspace.getConfiguration(NAME).get<boolean>("autoSetup", true)) {
      setupAgent(ws);
    }
  } catch (error) {
    log(`startup error: ${String(error)}`);
    void vscode.window.showErrorMessage(`mrc-board: ${String(error instanceof Error ? error.message : error)}`);
  }
  updateStatusBar();
  await applyWebviews();
}

export function deactivate(): void {
  stopServer();
}
