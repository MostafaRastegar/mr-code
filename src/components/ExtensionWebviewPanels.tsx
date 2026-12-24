'use client';

import { useMemo } from 'react';
import { invoke } from '../lib/tauri';
import { useStoreValue } from '../lib/hooks';
import {
  webviewPanelsStore,
  subscribeWebviewPanelMessages,
  type WebviewPanelState,
} from '../stores/webviews';
import { WebviewFrame } from './ExtensionWebview';
import './ExtensionWebview.css';

function ExtensionWebviewPanel({ panel }: { panel: WebviewPanelState }) {
  const subscribeMessages = useMemo(
    () => (handler: (message: unknown) => void) =>
      subscribeWebviewPanelMessages(panel.panelId, handler),
    [panel.panelId]
  );

  const handleMessage = useMemo(
    () => (message: unknown) => {
      void invoke('extension_webview_panel_post_message', {
        panelId: panel.panelId,
        message,
      }).catch((error) => {
        console.error('[ExtensionWebviewPanel] Failed to post message:', error);
      });
    },
    [panel.panelId]
  );

  if (!panel.visible) return null;

  return (
    <div className="extension-webview-panel-overlay" role="dialog" aria-label={panel.title}>
      {panel.html ? (
        <WebviewFrame
          html={panel.html}
          title={panel.title}
          subscribeMessages={subscribeMessages}
          onMessage={handleMessage}
        />
      ) : (
        <div className="extension-webview-placeholder">
          <p>Loading panel...</p>
        </div>
      )}
    </div>
  );
}

export default function ExtensionWebviewPanels() {
  const panels = useStoreValue(webviewPanelsStore);
  const list = Object.values(panels);
  if (list.length === 0) return null;
  return (
    <>
      {list.map((panel) => (
        <ExtensionWebviewPanel key={panel.panelId} panel={panel} />
      ))}
    </>
  );
}
