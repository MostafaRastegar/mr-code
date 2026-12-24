'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import './VirtualMessageList.css';

export interface VirtualMessageListProps<T> {
  items: T[];
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
  estimateHeight?: number;
  overscan?: number;
  followKey?: string;
  footer?: ReactNode;
  emptyState?: ReactNode;
  ariaLabel?: string;
}

interface VirtualRowProps {
  rowKey: string;
  offset: number;
  onMeasure: (key: string, height: number) => void;
  children: ReactNode;
}

function VirtualRow({ rowKey, offset, onMeasure, children }: VirtualRowProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = rowRef.current;
    if (!node) return;
    const report = () => {
      const height = node.getBoundingClientRect().height || node.offsetHeight;
      if (height > 0) onMeasure(rowKey, Math.ceil(height));
    };
    report();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(report);
    observer.observe(node);
    return () => observer.disconnect();
  }, [rowKey, onMeasure]);

  return (
    <div
      ref={rowRef}
      className="virtual-message-row"
      style={{ top: `${offset}px` }}
    >
      {children}
    </div>
  );
}

function findStartIndex(offsets: number[], target: number): number {
  const count = offsets.length - 1;
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return Math.min(lo, Math.max(0, count - 1));
}

export default function VirtualMessageList<T>({
  items,
  getKey,
  renderItem,
  className,
  estimateHeight = 120,
  overscan = 4,
  followKey,
  footer,
  emptyState,
  ariaLabel,
}: VirtualMessageListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const nearBottomRef = useRef(true);
  const lastFollowKeyRef = useRef<string | undefined>(undefined);
  const rafRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [heightsVersion, setHeightsVersion] = useState(0);

  const keys = useMemo(
    () => items.map((item, index) => getKey(item, index)),
    [items, getKey]
  );

  const offsets = useMemo(() => {
    void heightsVersion;
    const result = new Array<number>(keys.length + 1);
    result[0] = 0;
    for (let index = 0; index < keys.length; index += 1) {
      result[index + 1] =
        result[index] + Math.ceil(heightsRef.current.get(keys[index]) ?? estimateHeight);
    }
    return result;
  }, [keys, estimateHeight, heightsVersion]);

  const keySignature = useMemo(() => keys.join('\u0001'), [keys]);
  useEffect(() => {
    const known = heightsRef.current;
    const valid = new Set(keys);
    let removed = false;
    for (const key of Array.from(known.keys())) {
      if (!valid.has(key)) {
        known.delete(key);
        removed = true;
      }
    }
    if (removed) setHeightsVersion((value) => value + 1);
  }, [keySignature, keys]);

  const totalHeight = offsets[keys.length] ?? 0;
  const viewport = viewportHeight || 600;
  const maxScroll = Math.max(0, totalHeight - viewport);
  const effectiveScrollTop = Math.max(0, Math.min(scrollTop, maxScroll));
  const visibleStart = findStartIndex(
    offsets,
    Math.max(0, effectiveScrollTop - overscan * estimateHeight)
  );
  const visibleEnd = useMemo(() => {
    const limit = effectiveScrollTop + viewport + overscan * estimateHeight;
    let end = visibleStart;
    while (end < keys.length && offsets[end] < limit) {
      end += 1;
    }
    if (end === visibleStart && visibleStart < keys.length) {
      end = Math.min(keys.length, visibleStart + 1);
    }
    return end;
  }, [effectiveScrollTop, estimateHeight, keys.length, offsets, overscan, viewport, visibleStart]);

  const handleMeasure = useCallback((key: string, height: number) => {
    const previous = heightsRef.current.get(key);
    if (previous === undefined || Math.abs(previous - height) > 1) {
      heightsRef.current.set(key, height);
      setHeightsVersion((value) => value + 1);
    }
  }, []);

  const handleScroll = useCallback(() => {
    const node = containerRef.current;
    if (!node) return;
    nearBottomRef.current =
      node.scrollHeight - node.scrollTop - node.clientHeight <= 60;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (containerRef.current) {
        setScrollTop(containerRef.current.scrollTop);
      }
    });
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const updateViewport = () => setViewportHeight(node.clientHeight);
    updateViewport();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateViewport);
    observer.observe(node);
    return () => {
      observer.disconnect();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (keys.length === 0) return;
    const node = containerRef.current;
    if (!node) return;
    if (lastFollowKeyRef.current !== followKey) {
      lastFollowKeyRef.current = followKey;
      nearBottomRef.current = true;
    }
    if (nearBottomRef.current) {
      node.scrollTop = node.scrollHeight;
      setScrollTop(node.scrollTop);
    }
  }, [followKey, totalHeight, keys.length]);

  const visibleRows = [];
  for (let index = visibleStart; index < visibleEnd; index += 1) {
    const item = items[index];
    visibleRows.push(
      <VirtualRow
        key={keys[index]}
        rowKey={keys[index]}
        offset={offsets[index]}
        onMeasure={handleMeasure}
      >
        {renderItem(item, index)}
      </VirtualRow>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`virtual-message-list${className ? ` ${className}` : ''}`}
      onScroll={handleScroll}
      role="log"
      aria-label={ariaLabel}
    >
      {items.length === 0
        ? emptyState
        : (
          <div
            className="virtual-message-spacer"
            style={{ height: `${totalHeight}px` }}
          >
            {visibleRows}
          </div>
        )}
      {footer}
    </div>
  );
}
