'use client';

import { useEffect, useRef, useState } from 'react';
import './ResizeHandle.css';

export interface ResizeHandleProps {
  direction?: 'horizontal' | 'vertical';
  onResize?: (delta: number) => void;
  onResizeEvent?: (event: { delta: number }) => void;
  onResizeStart?: () => void;
  onResizeEnd?: () => void;
}

type ResizeCallbacks = {
  onResize?: (delta: number) => void;
  onResizeEvent?: (event: { delta: number }) => void;
  onResizeStart?: () => void;
  onResizeEnd?: () => void;
};

export default function ResizeHandle({
  direction = 'horizontal',
  onResize,
  onResizeEvent,
  onResizeStart,
  onResizeEnd,
}: ResizeHandleProps) {
  const [isResizing, setIsResizing] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const callbacksRef = useRef<ResizeCallbacks>({
    onResize,
    onResizeEvent,
    onResizeStart,
    onResizeEnd,
  });
  callbacksRef.current = { onResize, onResizeEvent, onResizeStart, onResizeEnd };

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const emitResize = (delta: number) => {
    callbacksRef.current.onResizeEvent?.({ delta });
    callbacksRef.current.onResize?.(delta);
  };

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    cleanupRef.current?.();
    const target = e.currentTarget;
    const pointerId = e.pointerId;
    const axis = (ev: { clientX: number; clientY: number }) =>
      direction === 'horizontal' ? ev.clientX : ev.clientY;

    let lastPos = axis(e);
    let pendingDelta = 0;
    let rafId: number | null = null;
    let finished = false;

    const handleMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const pos = axis(ev);
      const delta = pos - lastPos;
      lastPos = pos;
      if (delta === 0) return;
      pendingDelta += delta;
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (pendingDelta === 0) return;
          const nextDelta = pendingDelta;
          pendingDelta = 0;
          emitResize(nextDelta);
        });
      }
    };

    const cleanupOnly = () => {
      target.removeEventListener('pointermove', handleMove);
      target.removeEventListener('pointerup', handleUp);
      target.removeEventListener('pointercancel', handleCancel);
      target.removeEventListener('lostpointercapture', handleCancel);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('keydown', handleKey, true);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      try {
        if (target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        // Capture already released
      }
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
    };

    const finish = (ev?: PointerEvent) => {
      if (finished) return;
      if (ev && ev.pointerId !== pointerId) return;
      finished = true;
      if (pendingDelta !== 0) {
        const nextDelta = pendingDelta;
        pendingDelta = 0;
        emitResize(nextDelta);
      }
      cleanupOnly();
      cleanupRef.current = null;
      setIsResizing(false);
      callbacksRef.current.onResizeEnd?.();
    };

    const handleUp = (ev: PointerEvent) => finish(ev);
    const handleCancel = (ev: PointerEvent) => finish(ev);
    const handleBlur = () => finish();
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        finish();
      }
    };

    cleanupRef.current = cleanupOnly;
    try {
      target.setPointerCapture(pointerId);
    } catch {
      // Pointer capture unavailable
    }
    target.addEventListener('pointermove', handleMove);
    target.addEventListener('pointerup', handleUp);
    target.addEventListener('pointercancel', handleCancel);
    target.addEventListener('lostpointercapture', handleCancel);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('keydown', handleKey, true);
    document.body.style.cursor = direction === 'horizontal' ? 'ew-resize' : 'ns-resize';
    document.body.style.userSelect = 'none';
    setIsResizing(true);
    callbacksRef.current.onResizeStart?.();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 24 : 8;
    const isHorizontal = direction === 'horizontal';

    if ((isHorizontal && e.key === 'ArrowLeft') || (!isHorizontal && e.key === 'ArrowUp')) {
      e.preventDefault();
      emitResize(-step);
      callbacksRef.current.onResizeEnd?.();
    }

    if ((isHorizontal && e.key === 'ArrowRight') || (!isHorizontal && e.key === 'ArrowDown')) {
      e.preventDefault();
      emitResize(step);
      callbacksRef.current.onResizeEnd?.();
    }
  }

  const classes = [
    'resize-handle',
    direction === 'horizontal' ? 'horizontal' : 'vertical',
    isResizing ? 'resizing' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      role="separator"
      aria-orientation={direction}
      tabIndex={0}
      aria-label={direction === 'horizontal' ? 'Resize horizontally' : 'Resize vertically'}
    />
  );
}
