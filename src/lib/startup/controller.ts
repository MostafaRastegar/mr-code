import { listen, type UnlistenFn } from '../tauri';

import { startupPhase } from '../../stores/startup';
import { sessionCommands } from '../contracts/commands';
import { TauriEventName } from '../contracts/events';

/**
 * Startup Controller
 *
 * Drives the startup state machine by sequencing the phases:
 *   Booting -> Mounted -> ShellReady -> SessionConnecting -> ... -> Ready
 *
 * This is the only place that calls `startupPhase.transitionTo()`.
 * All other code should call methods on this controller rather than
 * transitioning the store directly.
 */

let sessionReadyUnlisten: UnlistenFn | null = null;

async function waitForSessionReadyEvent(): Promise<void> {
  if (sessionReadyUnlisten) {
    sessionReadyUnlisten();
    sessionReadyUnlisten = null;
  }

  let settled = false;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let resolvePromise: (() => void) | null = null;

  function cleanup() {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    if (sessionReadyUnlisten) {
      sessionReadyUnlisten();
      sessionReadyUnlisten = null;
    }
  }

  function doResolve() {
    if (settled) return;
    settled = true;
    cleanup();
    resolvePromise?.();
    resolvePromise = null;
  }

  const ready = new Promise<void>((resolve) => {
    resolvePromise = resolve;
    timeoutId = setTimeout(() => {
      if (settled) return;
      console.warn('[Startup] Timeout waiting for StateChanged event; proceeding to SessionReady');
      doResolve();
    }, 35000);
  });

  try {
    const unlisten = await listen(TauriEventName.session, (event: any) => {
      const { type, data } = event?.payload ?? {};
      if (type === 'StateChanged' && data?.state?.lifecycle === 'Ready') {
        doResolve();
      }
    });
    if (settled) {
      unlisten();
    } else {
      sessionReadyUnlisten = unlisten;
    }
  } catch (error) {
    console.warn('[Startup] Failed to subscribe to session events:', error);
  }

  try {
    const lifecycle = await sessionCommands.getLifecycle();
    if (lifecycle === 'Ready') {
      doResolve();
    }
  } catch {
    // The event listener and safety timeout remain active.
  }

  return ready;
}

export const startupController = {
  /** Mark that the app entry has started executing. */
  markBooting() {
    startupPhase.transitionTo('Booting');
  },

  /** Mark that the React app has been mounted to the DOM. */
  markMounted() {
    startupPhase.transitionTo('Mounted');
  },

  /** Mark that the AppShellController has finished initializing the layout. */
  markShellReady() {
    startupPhase.transitionTo('ShellReady');
  },

  /** Mark a fatal error during boot. */
  markError(message: string) {
    startupPhase.setError(message);
    startupPhase.transitionTo('Error');
  },

  /**
   * Initialize the backend session.
   *
   * Sequence:
   *   1. Query backend lifecycle.
   *   2. If already Ready, transition directly to SessionReady.
   *   3. If Initializing, wait for StateChanged event.
   *   4. If Uninitialized / Error, call initialize_session.
   *   5. Load extensions.
   */
  async initializeSession() {
    startupPhase.transitionTo('SessionConnecting');

    try {
      const lifecycle = await sessionCommands.getLifecycle();

      if (lifecycle === 'Ready') {
        // The session store will hydrate state and mark the phase ready below.
      } else if (lifecycle === 'Initializing') {
        startupPhase.transitionTo('SessionInitializing');
        await waitForSessionReadyEvent();
      } else {
        // Uninitialized, Error, or unknown — initializeSession attaches the
        // event listener before triggering backend initialization.
        startupPhase.transitionTo('SessionInitializing');
      }

      const { initializeSession: initializeSessionStore } = await import(
        '../../stores/session'
      );
      await initializeSessionStore();
      startupPhase.transitionTo('SessionReady');
      await this.loadExtensions();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[Startup] Session initialization failed:', message);
      startupPhase.setError(message);
      startupPhase.transitionTo('Error');
    }
  },

  /**
   * Load extensions in the background.
   *
   * The backend already handles extension scanning and auto-loading.
   * The frontend just transitions through ExtensionsLoading and
   * listens for StateChanged events to know when everything is up.
   */
  async loadExtensions() {
    startupPhase.transitionTo('ExtensionsLoading');

    // Give the backend a moment to finish extension scanning
    // before declaring Ready. In the future this should be gated
    // on a specific event from the backend.
    await new Promise((resolve) => setTimeout(resolve, 500));

    startupPhase.transitionTo('Ready');
  },

  /**
   * Retry initialization after an error.
   */
  retry() {
    startupPhase.setError(null);
    startupPhase.transitionTo('SessionConnecting');
    this.initializeSession();
  },
};
