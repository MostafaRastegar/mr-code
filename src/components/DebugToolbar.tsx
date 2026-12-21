'use client';
import { invoke } from '../lib/tauri';


import { useStoreValue } from '../lib/hooks';
import { debugSession } from '../lib/stores';
import type { DebugSession } from '../lib/types';
import './DebugToolbar.css';

export default function DebugToolbar() {
  const session = useStoreValue(debugSession);
  const sessionId = session?.id || null;
  const currentState: 'Stopped' | 'Running' | 'Paused' | 'Terminated' = session?.state || 'Stopped';

  async function startDebug() {
    if (!sessionId) {
      try {
        const id = await invoke<string>('create_debug_session', {
          name: 'Debug Session',
          adapterType: 'node',
        });

        await invoke('start_debugging', {
          sessionId: id,
          config: {
            type: 'node',
            request: 'launch',
            name: 'Debug',
            program: '${workspaceFolder}/index.js',
          },
        });

        const newSession = await invoke<DebugSession>('get_debug_session', { sessionId: id });
        debugSession.set(newSession);
        console.log('[Debug] Started session:', id);
      } catch (error) {
        console.error('[Debug] Failed to start:', error);
      }
    } else {
      try {
        await invoke('continue_debugging', { sessionId });
        const newSession = await invoke<DebugSession>('get_debug_session', { sessionId });
        debugSession.set(newSession);
        console.log('[Debug] Continued session');
      } catch (error) {
        console.error('[Debug] Failed to continue:', error);
      }
    }
  }

  async function pauseDebug() {
    if (!sessionId) return;
    try {
      await invoke('pause_debugging', { sessionId });
      const newSession = await invoke<DebugSession>('get_debug_session', { sessionId });
      debugSession.set(newSession);
      console.log('[Debug] Paused');
    } catch (error) {
      console.error('[Debug] Failed to pause:', error);
    }
  }

  async function stopDebug() {
    if (!sessionId) return;
    try {
      await invoke('stop_debugging', { sessionId });
      debugSession.set(null);
      console.log('[Debug] Stopped');
    } catch (error) {
      console.error('[Debug] Failed to stop:', error);
    }
  }

  async function stepOver() {
    if (!sessionId) return;
    try {
      await invoke('step_over', { sessionId });
      console.log('[Debug] Step over');
    } catch (error) {
      console.error('[Debug] Failed to step over:', error);
    }
  }

  async function stepInto() {
    if (!sessionId) return;
    try {
      await invoke('step_into', { sessionId });
      console.log('[Debug] Step into');
    } catch (error) {
      console.error('[Debug] Failed to step into:', error);
    }
  }

  async function stepOut() {
    if (!sessionId) return;
    try {
      await invoke('step_out', { sessionId });
      console.log('[Debug] Step out');
    } catch (error) {
      console.error('[Debug] Failed to step out:', error);
    }
  }

  const canStart = currentState === 'Stopped' || currentState === 'Terminated';
  const canPause = currentState === 'Running';
  const canContinue = currentState === 'Paused';
  const canStop = sessionId !== null && currentState !== 'Stopped' && currentState !== 'Terminated';
  const canStep = currentState === 'Paused';

  return (
    <div className="debug-toolbar">
      <div className="controls">
        <button
          className={`btn${canContinue ? ' active' : ''}`}
          disabled={!canStart && !canContinue}
          onClick={startDebug}
          title={canContinue ? 'Continue (F5)' : 'Start Debugging (F5)'}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M3 3v10l9-5z" />
          </svg>
        </button>

        <button className="btn" disabled={!canPause} onClick={pauseDebug} title="Pause (F6)">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 3h3v10H4zM9 3h3v10H9z" />
          </svg>
        </button>

        <button className="btn stop" disabled={!canStop} onClick={stopDebug} title="Stop (Shift+F5)">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <rect x="4" y="4" width="8" height="8" />
          </svg>
        </button>

        <div className="separator"></div>

        <button className="btn" disabled={!canStep} onClick={stepOver} title="Step Over (F10)">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M14 5.5l-4-3v2H7a3 3 0 00-3 3v1h1v-1a2 2 0 012-2h3v2l4-2.5z" />
            <path d="M4 9h1v4h6v-1h1v1a1 1 0 01-1 1H5a1 1 0 01-1-1V9z" />
          </svg>
        </button>

        <button className="btn" disabled={!canStep} onClick={stepInto} title="Step Into (F11)">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 10l-4-4h2.5V2h3v4H12l-4 4z" />
            <path d="M4 12h8v2H4z" />
          </svg>
        </button>

        <button className="btn" disabled={!canStep} onClick={stepOut} title="Step Out (Shift+F11)">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 6l-4 4h2.5v4h3v-4H12l-4-4z" />
            <path d="M4 2h8v2H4z" />
          </svg>
        </button>
      </div>

      {sessionId && (
        <div className="status">
          <span
            className={`status-dot${currentState === 'Running' ? ' running' : ''}${
              currentState === 'Paused' ? ' paused' : ''
            }`}
          ></span>
          <span className="status-text">{currentState}</span>
        </div>
      )}
    </div>
  );
}
