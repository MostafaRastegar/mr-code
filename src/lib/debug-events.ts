import { invoke, listen, type UnlistenFn } from './tauri';
import {
  debugSession,
  debugState,
  callStack,
  variables,
  scopes,
  debugConsole,
} from './stores';
import type { Scope, StackFrame, Variable } from './types';

let unlisteners: UnlistenFn[] = [];
let activeSessionId: string | null = null;
let activeThreadId = 1;
let topFrameId: number | null = null;
let initialized = false;

function appendConsole(text: string): void {
  if (!text) return;
  debugConsole.update((messages) => {
    const next = [...messages, text.replace(/\r?\n$/, '')];
    return next.length > 2000 ? next.slice(next.length - 2000) : next;
  });
}

function resetPausedState(): void {
  callStack.set([]);
  variables.set([]);
  scopes.set([]);
  topFrameId = null;
}

function setSessionState(state: 'Stopped' | 'Running' | 'Paused' | 'Terminated'): void {
  debugState.set(state);
  debugSession.update((session) => (session ? { ...session, state } : session));
}

async function dapRequest<T = any>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!activeSessionId) throw new Error('No active debug session');
  return invoke<T>('debug_dap_request', {
    sessionId: activeSessionId,
    command,
    arguments: args ?? {},
  });
}

async function loadVariables(reference: number, prefix = '', depth = 0): Promise<Variable[]> {
  if (!reference || depth > 1) return [];
  const result = await dapRequest<{ variables?: any[] }>('variables', {
    variablesReference: reference,
  });
  const entries = Array.isArray(result?.variables) ? result.variables : [];
  const output: Variable[] = [];
  for (const entry of entries) {
    const name = prefix ? `${prefix}.${entry.name}` : String(entry.name ?? '');
    output.push({
      name,
      value: String(entry.value ?? ''),
      type: entry.type,
      variablesReference: Number(entry.variablesReference ?? 0),
    });
    if (entry.variablesReference && depth < 1 && entry.name !== 'special variables') {
      const children = await loadVariables(Number(entry.variablesReference), name, depth + 1);
      output.push(...children);
    }
  }
  return output;
}

async function refreshPausedState(): Promise<void> {
  try {
    let threadId = activeThreadId;
    try {
      const threads = await dapRequest<{ threads?: Array<{ id: number }> }>('threads');
      if (threads?.threads && threads.threads.length > 0) {
        threadId = Number(threads.threads[0].id);
        activeThreadId = threadId;
      }
    } catch {
      // some adapters do not support threads; use the last known thread id
    }
    const stack = await dapRequest<{ stackFrames?: any[] }>('stackTrace', {
      threadId,
      startFrame: 0,
      levels: 20,
    });
    const frames: StackFrame[] = (stack?.stackFrames ?? []).map((frame: any) => ({
      id: Number(frame.id),
      name: String(frame.name ?? ''),
      source: frame.source
        ? {
            name: frame.source.name,
            path: frame.source.path,
            sourceReference: frame.source.sourceReference,
          }
        : undefined,
      line: Number(frame.line ?? 1),
      column: Number(frame.column ?? 1),
    }));
    callStack.set(frames);
    topFrameId = frames.length > 0 ? frames[0].id : null;
    if (topFrameId !== null) {
      const scopeResult = await dapRequest<{ scopes?: any[] }>('scopes', { frameId: topFrameId });
      const currentScopes: Scope[] = (scopeResult?.scopes ?? []).map((scope: any) => ({
        name: String(scope.name ?? ''),
        variablesReference: Number(scope.variablesReference ?? 0),
        expensive: Boolean(scope.expensive),
      }));
      const allVariables: Variable[] = [];
      for (const scope of currentScopes) {
        if (!scope.variablesReference || scope.expensive) continue;
        const scoped = await loadVariables(scope.variablesReference, '');
        allVariables.push(...scoped);
        break;
      }
      scopes.set([]);
      variables.set(allVariables);
    } else {
      scopes.set([]);
      variables.set([]);
    }
  } catch (error) {
    appendConsole(
      `Failed to load debug state: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function clearSession(): void {
  activeSessionId = null;
  topFrameId = null;
  activeThreadId = 1;
  setSessionState('Stopped');
  debugSession.set(null);
  resetPausedState();
}

export async function initializeDebugEvents(): Promise<() => void> {
  if (initialized) return () => {};
  initialized = true;
  unlisteners = [
    await listen<any>('debug-session-started', (event) => {
      const payload = event.payload ?? {};
      activeSessionId = String(payload.sessionId ?? '');
      activeThreadId = 1;
      topFrameId = null;
      debugSession.set({
        id: activeSessionId,
        name: String(payload.name ?? 'Debug'),
        state: 'Running',
        adapter_type: String(payload.type ?? ''),
      });
      debugState.set('Running');
      resetPausedState();
    }),
    await listen<any>('debug-session-terminated', (event) => {
      const payload = event.payload ?? {};
      if (!activeSessionId || !payload.sessionId || payload.sessionId === activeSessionId) {
        clearSession();
      }
    }),
    await listen<any>('debug-event', (event) => {
      const payload = event.payload ?? {};
      if (!payload.event) return;
      if (payload.sessionId && activeSessionId && payload.sessionId !== activeSessionId) return;
      const body = payload.body ?? {};
      switch (payload.event) {
        case 'stopped':
          activeThreadId = Number(body.threadId ?? activeThreadId) || activeThreadId;
          setSessionState('Paused');
          void refreshPausedState();
          break;
        case 'continued':
          setSessionState('Running');
          resetPausedState();
          break;
        case 'output': {
          const category = String(body.category ?? '');
          if (category === 'telemetry' || category === 'debugpySockets') break;
          const output = typeof body.output === 'string' ? body.output : '';
          if (output) appendConsole(output);
          break;
        }
        case 'exited':
          appendConsole(`\nProcess exited with code ${body.exitCode ?? 'unknown'}.`);
          break;
        case 'terminated':
          setSessionState('Stopped');
          clearSession();
          break;
        case 'process':
          if (body.name) appendConsole(`Debugging ${body.name}`);
          break;
        default:
          break;
      }
    }),
  ];
  return () => {
    for (const unlisten of unlisteners) {
      try {
        unlisten();
      } catch {}
    }
    unlisteners = [];
    initialized = false;
  };
}

export async function evaluateDebugExpression(expression: string): Promise<string> {
  if (!activeSessionId) return 'No active debug session';
  const evaluate = (context: 'repl' | 'watch') =>
    dapRequest<{ result?: string }>('evaluate', {
      expression,
      frameId: topFrameId ?? undefined,
      context,
    });
  try {
    const result = await evaluate('repl');
    return result?.result !== undefined ? String(result.result) : 'undefined';
  } catch (error) {
    try {
      const result = await evaluate('watch');
      return result?.result !== undefined ? String(result.result) : 'undefined';
    } catch {
      throw error;
    }
  }
}

export async function debugControl(
  action: 'continue' | 'pause' | 'next' | 'stepIn' | 'stepOut' | 'disconnect'
): Promise<void> {
  if (!activeSessionId) return;
  if (action === 'disconnect') {
    await invoke('stop_debugging', { sessionId: activeSessionId });
    clearSession();
    return;
  }
  if (action === 'continue' || action === 'pause') {
    await dapRequest(action, { threadId: activeThreadId });
  } else {
    await dapRequest(action, { threadId: activeThreadId });
  }
  if (action === 'continue') {
    setSessionState('Running');
    resetPausedState();
  }
}

export function getActiveDebugSessionId(): string | null {
  return activeSessionId;
}

export function getTopFrameId(): number | null {
  return topFrameId;
}

export function pushDebugConsole(message: string): void {
  appendConsole(message);
}

export function addVariables(list: Variable[]): void {
  variables.update((existing) => [...existing, ...list]);
}

export function clearDebugStores(): void {
  debugSession.set(null);
  debugState.set('Stopped');
  resetPausedState();
  debugConsole.set([]);
}
