'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, isTauriRuntime, listen } from '../lib/tauri';
import { editorStore, isDocumentDirty } from '../stores/editor';
import { IconAlertTriangle, IconExternalLink, IconRefresh } from '@tabler/icons-react';
import './HtmlPreview.css';

interface LiveServerInfo {
  url: string;
  root: string;
  file: string;
  port: number;
}

interface HtmlPreviewProps {
  path: string;
  content: string;
  rootPath: string | null;
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '');
}

function directoryOf(filePath: string): string {
  const normalized = normalizePath(filePath);
  const index = normalized.lastIndexOf('/');
  return index > 0 ? normalized.slice(0, index) : normalized;
}

function isPathInside(root: string, candidate: string): boolean {
  const normalizedRoot = normalizePath(root);
  const normalizedCandidate = normalizePath(candidate);
  return (
    normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(`${normalizedRoot}/`)
  );
}

function isVirtualPath(path: string): boolean {
  return path.startsWith('untitled:') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path);
}

function isWindowsDrivePath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path);
}

function appendQuery(url: string, key: string, value: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`;
}

export default function HtmlPreview({ path, content, rootPath }: HtmlPreviewProps) {
  const [info, setInfo] = useState<LiveServerInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [frameVersion, setFrameVersion] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [fallback, setFallback] = useState(false);
  const infoRef = useRef<LiveServerInfo | null>(null);
  infoRef.current = info;

  const reloadPreview = useCallback(() => {
    setFrameVersion((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setError(null);
    setLoading(true);
    setFallback(false);

    if (!isTauriRuntime()) {
      setFallback(true);
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }

    const candidateRoot =
      rootPath && isPathInside(rootPath, path) ? rootPath : directoryOf(path);
    void invoke<LiveServerInfo | null>('start_live_server', {
      root: candidateRoot,
      file: path,
    })
      .then((result) => {
        if (cancelled) return;
        if (!result || !result.url) {
          setFallback(true);
          setLoading(false);
          return;
        }
        setInfo(result);
        setLoading(false);
        setFrameVersion((value) => value + 1);
      })
      .catch((startError) => {
        if (cancelled) return;
        setError(startError instanceof Error ? startError.message : String(startError));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [path, rootPath, attempt]);

  useEffect(() => {
    if (!info) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    let unlisten: (() => void) | null = null;

    const collectFiles = () => {
      const files: Array<{ path: string; content: string }> = [];
      for (const file of editorStore.getState().openFiles.values()) {
        if (isVirtualPath(file.path) && !isWindowsDrivePath(file.path)) continue;
        if (!isPathInside(info.root, file.path)) continue;
        files.push({ path: file.path, content: file.content });
      }
      return files;
    };

    const sendOverrides = () => {
      void invoke('set_live_server_overrides', {
        root: info.root,
        files: collectFiles(),
      }).catch(() => {});
    };

    const dirtySnapshot = () => {
      const snapshot = new Map<string, boolean>();
      for (const [filePath, file] of editorStore.getState().openFiles.entries()) {
        if (!isPathInside(info.root, filePath)) continue;
        snapshot.set(filePath, isDocumentDirty(file.state));
      }
      return snapshot;
    };

    let previousDirty = dirtySnapshot();
    sendOverrides();

    const triggerReload = () => {
      if (cancelled || reloadTimer !== undefined) return;
      void invoke('bump_live_server', { root: info.root }).catch(() => {});
      setFrameVersion((value) => value + 1);
      reloadTimer = setTimeout(() => {
        reloadTimer = undefined;
      }, 250);
    };

    const unsubscribe = editorStore.subscribe(() => {
      if (cancelled) return;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        if (cancelled) return;
        sendOverrides();
        const currentDirty = dirtySnapshot();
        let saved = false;
        for (const [filePath, wasDirty] of previousDirty.entries()) {
          if (wasDirty && currentDirty.get(filePath) === false) {
            saved = true;
            break;
          }
        }
        previousDirty = currentDirty;
        if (saved) triggerReload();
      }, 120);
    });

    void listen<{ path?: string }>('file-changed', (event) => {
      const changedPath = event?.payload?.path;
      if (!changedPath || !isPathInside(info.root, changedPath)) return;
      sendOverrides();
      triggerReload();
    }).then((dispose) => {
      if (cancelled) dispose();
      else unlisten = dispose;
    });

    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (reloadTimer !== undefined) clearTimeout(reloadTimer);
      unsubscribe();
      unlisten?.();
    };
  }, [info]);

  const sourceUrl = info ? appendQuery(info.url, 'mrcode_frame', String(frameVersion)) : '';
  const displayUrl = info?.url ?? '';

  return (
    <div className="html-preview">
      <div className="html-preview-toolbar">
        <div className="html-preview-title">
          <span className="html-preview-live-dot" aria-hidden="true" />
          <span>Live Preview</span>
          {displayUrl && (
            <span className="html-preview-url" title={displayUrl}>
              {displayUrl}
            </span>
          )}
        </div>
        <div className="html-preview-actions">
          <button
            type="button"
            className="html-preview-btn"
            onClick={reloadPreview}
            title="Reload preview"
            aria-label="Reload preview"
          >
            <IconRefresh size={14} />
          </button>
          {displayUrl && (
            <button
              type="button"
              className="html-preview-btn"
              onClick={() => window.open(displayUrl, '_blank', 'noopener,noreferrer')}
              title="Open in browser"
              aria-label="Open in browser"
            >
              <IconExternalLink size={14} />
            </button>
          )}
        </div>
      </div>
      <div className="html-preview-frame-wrap">
        {loading && <div className="html-preview-message">Starting live preview…</div>}
        {error && !loading && (
          <div className="html-preview-message error">
            <IconAlertTriangle size={16} />
            <span>{error}</span>
            <button
              type="button"
              className="html-preview-btn"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Retry
            </button>
          </div>
        )}
        {!loading && !error && fallback && (
          <iframe
            key={`${path}:${frameVersion}`}
            className="html-preview-frame"
            title="HTML preview"
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"
            srcDoc={content}
          />
        )}
        {!loading && !error && info && (
          <iframe
            key={`${path}:${frameVersion}`}
            className="html-preview-frame"
            title="HTML live preview"
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock"
            src={sourceUrl}
          />
        )}
      </div>
    </div>
  );
}
