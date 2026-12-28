import { get, writable } from './store';
import { getMonacoInstance } from './monaco-instance';
import { activeActivity } from './activity-store';
import { editorStore } from '../stores/editor';
import { workspaceStore } from '../stores/workspace';

type FocusArea = 'editor' | 'sidebar' | 'panel' | 'other';

export interface CommandContext {
  activeEditor: boolean;
  editorFocus: boolean;
  editorTextFocus: boolean;
  editorHasSelection: boolean;
  editorReadonly: boolean;
  editorHasImplementationProvider: boolean;
  explorerViewletFocus: boolean;
  explorerViewletVisible: boolean;
  filesExplorerFocus: boolean;
  explorerResourceIsRoot: boolean;
  explorerResourceReadonly: boolean;
  inputFocus: boolean;
  svgeditorWebviewFocus: boolean;
  searchViewletFocus: boolean;
  scmViewletFocus: boolean;
  sideBarFocus: boolean;
  resourceExtname?: string;
  activeEditorLangId?: string;
  custom?: Record<string, unknown>;
}

const focusedArea = writable<FocusArea>('other');
let trackingInitialized = false;
let webviewInputFocused = false;

export function setWebviewInputFocused(value: boolean): void {
  webviewInputFocused = value;
}

function resolveFocusArea(target: EventTarget | null): FocusArea {
  if (!(target instanceof HTMLElement)) {
    return 'other';
  }

  const focusRoot = target.closest<HTMLElement>('[data-command-focus]');
  const area = focusRoot?.dataset.commandFocus;

  if (area === 'editor' || area === 'sidebar' || area === 'panel') {
    return area;
  }

  return 'other';
}

export function initializeCommandContextTracking() {
  if (trackingInitialized || typeof document === 'undefined') {
    return;
  }

  trackingInitialized = true;

  document.addEventListener(
    'focusin',
    (event) => {
      focusedArea.set(resolveFocusArea(event.target));
    },
    true,
  );

  document.addEventListener(
    'focusout',
    () => {
      window.setTimeout(() => {
        focusedArea.set(resolveFocusArea(document.activeElement));
      }, 0);
    },
    true,
  );
}

export function getCommandContext(): CommandContext {
  const editorState = get(editorStore);
  const workspaceState = get(workspaceStore);
  const activity = get(activeActivity);
  const area = get(focusedArea);
  const editor = getMonacoInstance();
  const selection = editor?.getSelection();
  const activeTab = editorState.tabs.find((tab) => tab.id === editorState.activeTabId);
  const extSource = activeTab?.path || workspaceState.selectedFile || undefined;
  const resourceExtname = extSource?.includes('.')
    ? `.${extSource.split('.').pop()}`
    : undefined;
  const activeFile = activeTab ? editorState.openFiles.get(activeTab.path) : undefined;
  let editorHasImplementationProvider = false;
  try {
    const action = editor?.getAction?.('editor.action.goToImplementation');
    const supported = action?.isSupported?.();
    editorHasImplementationProvider =
      supported === true || (supported !== undefined && typeof supported !== 'object');
  } catch {
    editorHasImplementationProvider = false;
  }
  const editorTextFocus = !!editor?.hasTextFocus?.() || area === 'editor';
  const explorerFocused = area === 'sidebar' && activity === 'explorer';
  const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
  const inputFocus =
    webviewInputFocused ||
    (activeElement instanceof HTMLElement &&
      (activeElement.tagName.toLowerCase() === 'input' ||
        activeElement.tagName.toLowerCase() === 'textarea' ||
        activeElement.tagName.toLowerCase() === 'select' ||
        activeElement.isContentEditable));
  const selectedPath = workspaceState.selectedFile;
  const rootPath = workspaceState.rootPath;
  const explorerResourceIsRoot = Boolean(selectedPath && rootPath && selectedPath === rootPath);

  return {
    activeEditor: !!activeTab,
    editorFocus: area === 'editor',
    editorTextFocus,
    editorHasSelection: !!selection && !selection.isEmpty(),
    editorReadonly: false,
    editorHasImplementationProvider,
    explorerViewletFocus: explorerFocused,
    explorerViewletVisible: activity === 'explorer',
    filesExplorerFocus: explorerFocused,
    explorerResourceIsRoot,
    explorerResourceReadonly: false,
    inputFocus,
    svgeditorWebviewFocus: false,
    searchViewletFocus: area === 'sidebar' && activity === 'search',
    scmViewletFocus: area === 'sidebar' && activity === 'scm',
    sideBarFocus: area === 'sidebar',
    resourceExtname,
    activeEditorLangId: activeFile?.language,
  };
}
