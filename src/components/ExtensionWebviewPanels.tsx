'use client';

import { useEffect, useMemo } from 'react';
import { invoke } from '../lib/tauri';
import { useStoreSelector } from '../lib/hooks';
import {
  webviewPanelsStore,
  removeWebviewPanel,
  subscribeWebviewPanelMessages,
} from '../stores/webviews';
import { editorStore, type EditorTab } from '../stores/editor';
import { WebviewFrame } from './ExtensionWebview';
import './ExtensionWebview.css';

let syncing = false;
const attachedPanels = new Set<string>();

function syncWebviewTabs(): void {
  if (syncing) return;
  syncing = true;
  try {
    const panels = webviewPanelsStore.getState();
    const panelIds = new Set(Object.keys(panels));

    for (const tab of editorStore.getState().tabs) {
      if (tab.kind !== 'webview' || !tab.webviewPanelId) continue;
      if (!panelIds.has(tab.webviewPanelId)) {
        attachedPanels.delete(tab.webviewPanelId);
        editorStore.removeWebviewTab(tab.webviewPanelId);
      }
    }

    const tabsByPanel = new Map<string, EditorTab>();
    for (const tab of editorStore.getState().tabs) {
      if (tab.kind === 'webview' && tab.webviewPanelId) {
        tabsByPanel.set(tab.webviewPanelId, tab);
      }
    }

    for (const panel of Object.values(panels)) {
      const title = panel.title || panel.viewType || 'Extension Panel';
      const tab = tabsByPanel.get(panel.panelId);
      if (!tab) {
        if (attachedPanels.has(panel.panelId)) {
          attachedPanels.delete(panel.panelId);
          removeWebviewPanel(panel.panelId);
          void invoke('extension_webview_panel_dispose', { panelId: panel.panelId }).catch(
            (error) => {
              console.error('[ExtensionWebviewPanel] Failed to dispose panel:', error);
            }
          );
        } else {
          attachedPanels.add(panel.panelId);
          editorStore.openWebviewTab({
            panelId: panel.panelId,
            title,
            viewType: panel.viewType,
          });
        }
      } else if (tab.label !== title) {
        editorStore.updateWebviewTabTitle(panel.panelId, title);
      }
    }
  } finally {
    syncing = false;
  }
}

export function EditorWebviewPanel({ panelId, title }: { panelId: string; title?: string }) {
  const panel = useStoreSelector(webviewPanelsStore, (panels) => panels[panelId]);

  const subscribeMessages = useMemo(
    () => (handler: (message: unknown) => void) =>
      subscribeWebviewPanelMessages(panelId, handler),
    [panelId]
  );

  const handleMessage = useMemo(
    () => (message: unknown) => {
      void invoke('extension_webview_panel_post_message', {
        panelId,
        message,
      }).catch((error) => {
        console.error('[ExtensionWebviewPanel] Failed to post message:', error);
      });
    },
    [panelId]
  );

  if (!panel) {
    return (
      <div className="extension-webview-placeholder">
        <p>Panel is closed.</p>
      </div>
    );
  }

  if (!panel.html) {
    return (
      <div className="extension-webview-placeholder">
        <p>Loading panel...</p>
      </div>
    );
  }

  return (
    <WebviewFrame
      html={panel.html}
      title={title || panel.title}
      subscribeMessages={subscribeMessages}
      onMessage={handleMessage}
    />
  );
}

export default function ExtensionWebviewPanels() {
  useEffect(() => {
    const unsubscribePanels = webviewPanelsStore.subscribe(() => syncWebviewTabs());
    const unsubscribeEditor = editorStore.subscribe(() => syncWebviewTabs());
    syncWebviewTabs();
    return () => {
      unsubscribePanels();
      unsubscribeEditor();
    };
  }, []);

  return null;
}
