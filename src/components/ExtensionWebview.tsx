'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '../lib/tauri';
import { useStoreValue } from '../lib/hooks';
import {
  webviewViewsStore,
  updateWebviewView,
  subscribeWebviewViewMessages,
} from '../stores/webviews';
import type { WebviewViewState } from '../stores/webviews';
import { setWebviewInputFocused } from '../lib/command-context';
import { dispatchForwardedWebviewKey } from '../lib/webview-keys';
import './ExtensionWebview.css';

interface WebviewFrameProps {
  html: string;
  title?: string;
  className?: string;
  subscribeMessages: (handler: (message: unknown) => void) => () => void;
  onMessage: (message: unknown) => void;
}

function prepareWebviewHtml(html: string): string {
  if (!html || html.includes('data-mrcode-webview-shim')) return html;
  const nonceMatch = html.match(/nonce=["']([^"']+)["']/);
  const nonceAttr = nonceMatch ? ` nonce="${nonceMatch[1]}"` : '';
  const shim = `<script${nonceAttr} data-mrcode-webview-shim="1">(function(){if(typeof window.acquireVsCodeApi==='function')return;var state;window.acquireVsCodeApi=function(){return{postMessage:function(message){try{window.parent.postMessage({source:'mrcode-webview',message:message},'*');}catch(error){console.error('[mrcode webview] postMessage failed',error);}},getState:function(){return state;},setState:function(next){state=next;}};};})();</script>`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}${shim}`);
  }
  return `${shim}${html}`;
}

function isEditableWebviewTarget(target: EventTarget | null): boolean {
  const element = target as { tagName?: unknown; isContentEditable?: unknown } | null;
  if (!element || typeof element.tagName !== 'string') return false;
  const tagName = element.tagName.toLowerCase();
  return (
    tagName === 'input' ||
    tagName === 'textarea' ||
    tagName === 'select' ||
    element.isContentEditable === true
  );
}

export function WebviewFrame({
  html,
  title,
  className,
  subscribeMessages,
  onMessage,
}: WebviewFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const readyRef = useRef(false);
  const pendingRef = useRef<unknown[]>([]);
  const detachKeyForwardingRef = useRef<(() => void) | null>(null);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const postToFrame = (message: unknown) => {
    const frame = iframeRef.current;
    if (!frame?.contentWindow || !readyRef.current) {
      pendingRef.current.push(message);
      if (pendingRef.current.length > 100) pendingRef.current.shift();
      return;
    }
    try {
      frame.contentWindow.postMessage(message, '*');
    } catch (error) {
      console.error('[Webview] Failed to post message to frame:', error);
    }
  };

  useEffect(() => {
    const handleWindowMessage = (event: MessageEvent) => {
      const frame = iframeRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const payload = event.data;
      if (payload && typeof payload === 'object' && (payload as { source?: unknown }).source === 'mrcode-webview') {
        onMessageRef.current((payload as { message?: unknown }).message);
      } else {
        onMessageRef.current(payload);
      }
    };
    window.addEventListener('message', handleWindowMessage);
    return () => window.removeEventListener('message', handleWindowMessage);
  }, []);

  useEffect(() => {
    return subscribeMessages((message) => postToFrame(message));
  }, [subscribeMessages]);

  useEffect(() => {
    readyRef.current = false;
    pendingRef.current = [];
    return () => {
      detachKeyForwardingRef.current?.();
      detachKeyForwardingRef.current = null;
    };
  }, [html]);

  function attachKeyForwarding() {
    detachKeyForwardingRef.current?.();
    detachKeyForwardingRef.current = null;
    const frame = iframeRef.current;
    let frameWindow: Window | null = null;
    try {
      frameWindow = frame?.contentWindow ?? null;
    } catch {
      frameWindow = null;
    }
    if (!frameWindow) return;

    const handleKey = (event: Event) => {
      const keyEvent = event as KeyboardEvent;
      const handled = dispatchForwardedWebviewKey({
        type: keyEvent.type as 'keydown' | 'keyup',
        key: keyEvent.key,
        code: keyEvent.code,
        ctrlKey: keyEvent.ctrlKey,
        shiftKey: keyEvent.shiftKey,
        altKey: keyEvent.altKey,
        metaKey: keyEvent.metaKey,
        repeat: keyEvent.repeat,
        isInput: isEditableWebviewTarget(keyEvent.target),
      });
      if (handled) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        keyEvent.stopImmediatePropagation();
      }
    };
    const handleFocus = (event: Event) => {
      setWebviewInputFocused(isEditableWebviewTarget(event.target));
    };

    try {
      frameWindow.addEventListener('keydown', handleKey, true);
      frameWindow.addEventListener('keyup', handleKey, true);
      frameWindow.document.addEventListener('focusin', handleFocus, true);
      frameWindow.document.addEventListener('focusout', handleFocus, true);
    } catch (error) {
      console.error('[Webview] Failed to attach key forwarding:', error);
      return;
    }

    detachKeyForwardingRef.current = () => {
      try {
        frameWindow?.removeEventListener('keydown', handleKey, true);
        frameWindow?.removeEventListener('keyup', handleKey, true);
        frameWindow?.document.removeEventListener('focusin', handleFocus, true);
        frameWindow?.document.removeEventListener('focusout', handleFocus, true);
      } catch {
        // Frame already destroyed
      }
      setWebviewInputFocused(false);
    };
  }

  function handleLoad() {
    readyRef.current = true;
    const queued = pendingRef.current.splice(0);
    for (const message of queued) {
      postToFrame(message);
    }
    attachKeyForwarding();
  }

  return (
    <iframe
      ref={iframeRef}
      className={`extension-webview-frame${className ? ` ${className}` : ''}`}
      title={title || 'Extension webview'}
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
      srcDoc={prepareWebviewHtml(html)}
      onLoad={handleLoad}
    />
  );
}

export interface ExtensionWebviewViewProps {
  viewId: string;
  title?: string;
}

export default function ExtensionWebviewView({ viewId, title }: ExtensionWebviewViewProps) {
  const views = useStoreValue(webviewViewsStore);
  const state: WebviewViewState | undefined = views[viewId];
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState(!state?.html);
  const viewStateRef = useRef(state);
  viewStateRef.current = state;

  useEffect(() => {
    if (state?.html) {
      setError(null);
    }
  }, [state?.html]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setResolving(!viewStateRef.current?.html);

    const load = async () => {
      try {
        const existing = await invoke<WebviewViewState | null>('extension_webview_view_state', {
          viewId,
        });
        if (cancelled) return;
        if (existing && existing.html) {
          updateWebviewView(viewId, existing);
          setResolving(false);
          void invoke('extension_webview_view_set_visible', { viewId, visible: true }).catch(() => {});
          return;
        }
        await invoke('extension_webview_view_resolve', { viewId });
        if (cancelled) return;
        const resolved = await invoke<WebviewViewState | null>('extension_webview_view_state', {
          viewId,
        });
        if (cancelled) return;
        if (resolved) {
          updateWebviewView(viewId, resolved);
        }
        setResolving(false);
        void invoke('extension_webview_view_set_visible', { viewId, visible: true }).catch(() => {});
      } catch (loadError) {
        if (cancelled) return;
        setResolving(false);
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      }
    };

    void load();

    return () => {
      cancelled = true;
      void invoke('extension_webview_view_set_visible', { viewId, visible: false }).catch(() => {});
    };
  }, [viewId]);

  const subscribeMessages = useMemo(
    () => (handler: (message: unknown) => void) => subscribeWebviewViewMessages(viewId, handler),
    [viewId]
  );

  const handleMessage = useMemo(
    () => (message: unknown) => {
      void invoke('extension_webview_view_post_message', { viewId, message }).catch((postError) => {
        console.error('[ExtensionWebviewView] Failed to post message:', postError);
      });
    },
    [viewId]
  );

  if (error && !state?.html) {
    return (
      <div className="extension-webview-placeholder extension-webview-error">
        <p>Failed to open {title || viewId}</p>
        <small>{error}</small>
      </div>
    );
  }

  if (!state?.html) {
    return (
      <div className="extension-webview-placeholder">
        <p>{resolving ? `Loading ${title || 'view'}...` : 'View is not ready yet.'}</p>
      </div>
    );
  }

  return (
    <WebviewFrame
      html={state.html}
      title={title || viewId}
      className="extension-webview-view-frame"
      subscribeMessages={subscribeMessages}
      onMessage={handleMessage}
    />
  );
}
