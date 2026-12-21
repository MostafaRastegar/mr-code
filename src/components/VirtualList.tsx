'use client';

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import './VirtualList.css';

export interface VirtualListOptions {
  itemHeight: number;
  overscan?: number;
}

export interface VirtualListProps<T = any> {
  items: T[];
  options?: VirtualListOptions;
  children: (item: T, index: number) => ReactNode;
}

export default function VirtualList<T = any>({
  items = [],
  options = { itemHeight: 24, overscan: 5 },
  children,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);

  const itemHeight = options.itemHeight;
  const overscan = options.overscan ?? 5;

  const totalHeight = items.length * itemHeight;
  const startIndex = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
  const visibleCount = Math.ceil(containerHeight / itemHeight) + overscan * 2;
  const endIndex = Math.min(items.length, startIndex + visibleCount);
  const visibleItems = items.slice(startIndex, endIndex);
  const offsetY = startIndex * itemHeight;

  function handleScroll() {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      if (containerRef.current) {
        setScrollTop(containerRef.current.scrollTop);
      }
      rafIdRef.current = null;
    });
  }

  useEffect(() => {
    const containerEl = containerRef.current;
    if (containerEl) {
      setContainerHeight(containerEl.clientHeight);
    }

    const resizeObserver = new ResizeObserver(() => {
      if (containerRef.current) {
        setContainerHeight(containerRef.current.clientHeight);
      }
    });

    if (containerEl) {
      resizeObserver.observe(containerEl);
    }

    return () => {
      resizeObserver.disconnect();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="virtual-list-container"
      onScroll={handleScroll}
    >
      <div className="virtual-list-spacer" style={{ height: `${totalHeight}px` }}>
        <div
          className="virtual-list-content"
          style={{ transform: `translateY(${offsetY}px)` }}
        >
          {visibleItems.map((item, i) => (
            <Fragment key={startIndex + i}>{children(item, startIndex + i)}</Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
