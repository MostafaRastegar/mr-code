'use client';
import { useStoreValue } from '../lib/hooks';
import { debugSession, debugState } from '../lib/stores';
import { get } from '../lib/store';
import { editorStore } from '../stores/editor';
import { executeCommand } from '../lib/command-dispatcher';
import { debugControl } from '../lib/debug-events';
import { IconPlayerPause, IconPlayerPlay, IconPlayerSkipForward, IconPlayerStop, IconStepInto, IconStepOut } from '@tabler/icons-react';
import './DebugToolbar.css';

export default function DebugToolbar() {
  const session = useStoreValue(debugSession);
  const state = useStoreValue(debugState);
  const sessionId = session?.id || null;
  const currentState = state;

  async function startDebug() {
    if (!sessionId) {
      const editor = get(editorStore);
      const tab = editor.tabs.find((entry) => entry.id === editor.activeTabId);
      if (!tab?.path) {
        return;
      }
      try {
        if (/\.(py|pyw)$/i.test(tab.path)) {
          await executeCommand('mrcode.python.debugFile');
        } else if (/\.(c|cc|cp|cpp|cxx|c\+\+)$/i.test(tab.path)) {
          await executeCommand('mrcode.cpp.debugFile');
        } else {
          return;
        }
      } catch (error) {
        console.error('[Debug] Failed to start:', error);
      }
    } else {
      try {
        await debugControl('continue');
      } catch (error) {
        console.error('[Debug] Failed to continue:', error);
      }
    }
  }

  async function pauseDebug() {
    if (!sessionId) return;
    try {
      await debugControl('pause');
    } catch (error) {
      console.error('[Debug] Failed to pause:', error);
    }
  }

  async function stopDebug() {
    if (!sessionId) return;
    try {
      await debugControl('disconnect');
    } catch (error) {
      console.error('[Debug] Failed to stop:', error);
    }
  }

  async function stepOver() {
    if (!sessionId) return;
    try {
      await debugControl('next');
    } catch (error) {
      console.error('[Debug] Failed to step over:', error);
    }
  }

  async function stepInto() {
    if (!sessionId) return;
    try {
      await debugControl('stepIn');
    } catch (error) {
      console.error('[Debug] Failed to step into:', error);
    }
  }

  async function stepOut() {
    if (!sessionId) return;
    try {
      await debugControl('stepOut');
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
          <IconPlayerPlay size={16} />
        </button>

        <button className="btn" disabled={!canPause} onClick={pauseDebug} title="Pause (F6)">
          <IconPlayerPause size={16} />
        </button>

        <button className="btn stop" disabled={!canStop} onClick={stopDebug} title="Stop (Shift+F5)">
          <IconPlayerStop size={16} />
        </button>

        <div className="separator"></div>

        <button className="btn" disabled={!canStep} onClick={stepOver} title="Step Over (F10)">
          <IconPlayerSkipForward size={16} />
        </button>

        <button className="btn" disabled={!canStep} onClick={stepInto} title="Step Into (F11)">
          <IconStepInto size={16} />
        </button>

        <button className="btn" disabled={!canStep} onClick={stepOut} title="Step Out (Shift+F11)">
          <IconStepOut size={16} />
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
