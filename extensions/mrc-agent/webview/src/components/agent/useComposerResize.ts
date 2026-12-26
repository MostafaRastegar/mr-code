import { useEffect, useRef, useState } from 'react';

const COMPOSER_HEIGHT_DEFAULT = 64;
const COMPOSER_HEIGHT_MIN = 48;
const COMPOSER_HEIGHT_MAX = 320;
const COMPOSER_HEIGHT_STORAGE_KEY = 'forge-agent-composer-height';

export function useComposerResize() {
  const [composerHeight, setComposerHeight] = useState(() => {
    if (typeof window === 'undefined') return COMPOSER_HEIGHT_DEFAULT;
    try {
      const stored = Number(window.localStorage.getItem(COMPOSER_HEIGHT_STORAGE_KEY));
      return Number.isFinite(stored) && stored > 0
        ? Math.round(Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, stored)))
        : COMPOSER_HEIGHT_DEFAULT;
    } catch {
      return COMPOSER_HEIGHT_DEFAULT;
    }
  });
  const composerResizeRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(COMPOSER_HEIGHT_STORAGE_KEY, String(composerHeight));
    } catch {
      // Ignore storage failures (private mode, quota).
    }
  }, [composerHeight]);

  function handleComposerResizePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    composerResizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: composerHeight,
    };
  }

  function handleComposerResizePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = composerResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = drag.startHeight + (drag.startY - event.clientY);
    setComposerHeight(
      Math.round(Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, next)))
    );
  }

  function handleComposerResizePointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    const drag = composerResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    composerResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleComposerResizeKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setComposerHeight((height) =>
        Math.round(Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, height + 24)))
      );
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setComposerHeight((height) =>
        Math.round(Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, height - 24)))
      );
    } else if (event.key === 'Home') {
      event.preventDefault();
      setComposerHeight(COMPOSER_HEIGHT_DEFAULT);
    }
  }

  return {
    composerHeight,
    setComposerHeight,
    handleComposerResizePointerDown,
    handleComposerResizePointerMove,
    handleComposerResizePointerEnd,
    handleComposerResizeKeyDown,
    resetComposerHeight: () => setComposerHeight(COMPOSER_HEIGHT_DEFAULT),
  };
}
