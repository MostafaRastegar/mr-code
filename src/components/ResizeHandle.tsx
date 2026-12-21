'use client';

import { useState } from 'react';
import './ResizeHandle.css';

export interface ResizeHandleProps {
  direction?: 'horizontal' | 'vertical';
  onResize?: (delta: number) => void;
  onResizeEvent?: (event: { delta: number }) => void;
}

export default function ResizeHandle({
  direction = 'horizontal',
  onResize,
  onResizeEvent,
}: ResizeHandleProps) {
  const [isResizing, setIsResizing] = useState(false);

  const emitResize = (delta: number) => {
    onResizeEvent?.({ delta });
    onResize?.(delta);
  };

  const handleMouseMove = (e: MouseEvent, startPosRef: { current: number }) => {
    const currentPos = direction === 'horizontal' ? e.clientX : e.clientY;
    const delta = currentPos - startPosRef.current;
    emitResize(delta);
    startPosRef.current = currentPos;
  };

  function handleMouseDown(e: React.MouseEvent) {
    const startPosRef = {
      current: direction === 'horizontal' ? e.clientX : e.clientY,
    };
    setIsResizing(true);

    const onMove = (ev: MouseEvent) => handleMouseMove(ev, startPosRef);
    const onUp = () => {
      setIsResizing(false);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    e.preventDefault();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 24 : 8;
    const isHorizontal = direction === 'horizontal';

    if ((isHorizontal && e.key === 'ArrowLeft') || (!isHorizontal && e.key === 'ArrowUp')) {
      e.preventDefault();
      emitResize(-step);
    }

    if ((isHorizontal && e.key === 'ArrowRight') || (!isHorizontal && e.key === 'ArrowDown')) {
      e.preventDefault();
      emitResize(step);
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
      onMouseDown={handleMouseDown}
      onKeyDown={handleKeyDown}
      role="separator"
      aria-orientation={direction}
      tabIndex={0}
      aria-label={direction === 'horizontal' ? 'Resize horizontally' : 'Resize vertically'}
    />
  );
}
