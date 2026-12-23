import { WindowEventName, dispatchWindowEvent } from './contracts/events';
import { toastStore } from './error-handler';

export interface ExplorerHistoryAction {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

const MAX_HISTORY = 100;
const undoStack: ExplorerHistoryAction[] = [];
const redoStack: ExplorerHistoryAction[] = [];

export function pushExplorerHistory(action: ExplorerHistoryAction): void {
  undoStack.push(action);
  if (undoStack.length > MAX_HISTORY) {
    undoStack.shift();
  }
  redoStack.length = 0;
}

export function canUndoExplorer(): boolean {
  return undoStack.length > 0;
}

export function canRedoExplorer(): boolean {
  return redoStack.length > 0;
}

export async function undoExplorer(): Promise<boolean> {
  const action = undoStack.pop();
  if (!action) return false;
  try {
    await action.undo();
    redoStack.push(action);
    dispatchWindowEvent(WindowEventName.refreshWorkspace);
    toastStore.show({
      type: 'info',
      message: `Undo: ${action.label}`,
      duration: 1500,
    });
    return true;
  } catch (error) {
    undoStack.push(action);
    toastStore.show({
      type: 'error',
      message: `Undo failed: ${error instanceof Error ? error.message : String(error)}`,
      duration: 4000,
    });
    return false;
  }
}

export async function redoExplorer(): Promise<boolean> {
  const action = redoStack.pop();
  if (!action) return false;
  try {
    await action.redo();
    undoStack.push(action);
    dispatchWindowEvent(WindowEventName.refreshWorkspace);
    toastStore.show({
      type: 'info',
      message: `Redo: ${action.label}`,
      duration: 1500,
    });
    return true;
  } catch (error) {
    redoStack.push(action);
    toastStore.show({
      type: 'error',
      message: `Redo failed: ${error instanceof Error ? error.message : String(error)}`,
      duration: 4000,
    });
    return false;
  }
}
