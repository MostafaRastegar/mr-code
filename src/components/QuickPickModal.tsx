'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useMemo, useRef, useState } from 'react';

import { clearQuickPick, type QuickPickEntry, type QuickPickState } from '../stores/quickPick';
import { focusTrap } from '../lib/focus-trap';
import './QuickPickModal.css';

export interface QuickPickModalProps {
  request: QuickPickState;
}

function matchesFilter(
  item: QuickPickEntry,
  value: string,
  request: QuickPickState
): boolean {
  if (!value.trim()) {
    return true;
  }

  const target = value.toLowerCase();
  if (item.label.toLowerCase().includes(target)) {
    return true;
  }

  if (request.matchOnDescription && item.description?.toLowerCase().includes(target)) {
    return true;
  }

  if (request.matchOnDetail && item.detail?.toLowerCase().includes(target)) {
    return true;
  }

  return false;
}

export default function QuickPickModal({ request }: QuickPickModalProps) {
  const [filter, setFilter] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [selections, setSelections] = useState<Set<number>>(new Set());

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const submittingRef = useRef(false);

  const filteredItems = useMemo(
    () =>
      request.items.filter((item) =>
        matchesFilter(item, filter, request)
      ),
    [request.items, request.matchOnDescription, request.matchOnDetail, filter]
  );

  useEffect(() => {
    setFilter('');
    setSelectedIndex(0);
    setSelections(new Set());
    setSubmitting(false);
    submittingRef.current = false;

    if (request.canPickMany) {
      const picked = request.items
        .filter(
          (item) => item.raw && typeof item.raw === 'object' && (item.raw as any).picked
        )
        .map((item) => item.id);
      setSelections(new Set<number>(picked));
    } else {
      const pickedIndex = request.items.findIndex(
        (item) => item.raw && typeof item.raw === 'object' && (item.raw as any).picked
      );
      setSelectedIndex(pickedIndex >= 0 ? pickedIndex : 0);
    }

    queueMicrotask(() => {
      searchInputRef.current?.focus();
    });
  }, [request.id]);

  useEffect(() => {
    setSelectedIndex((prev) =>
      prev >= filteredItems.length
        ? filteredItems.length > 0
          ? filteredItems.length - 1
          : 0
        : prev
    );
  }, [filteredItems.length]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);

    return () => window.clearTimeout(handle);
  }, []);

  async function submitSelection(indexOverride?: number) {
    if (submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);

    try {
      if (request.canPickMany) {
        const selected = request.items
          .filter((item) => selections.has(item.id))
          .map((item) => item.raw);
        await invoke('window_quick_pick_select', {
          requestId: request.id,
          selection: selected.length > 0 ? selected : null,
        });
      } else {
        const index = indexOverride ?? selectedIndex;
        const entry = filteredItems[index];
        await invoke('window_quick_pick_select', {
          requestId: request.id,
          selection: entry ? entry.raw : null,
        });
      }
    } catch (error) {
      console.error('[QuickPickModal] Failed to resolve quick pick:', error);
    } finally {
      clearQuickPick();
    }
  }

  async function cancel() {
    if (submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await invoke('window_quick_pick_select', {
        requestId: request.id,
        selection: null,
      });
    } catch (error) {
      console.error('[QuickPickModal] Failed to cancel quick pick:', error);
    } finally {
      clearQuickPick();
    }
  }

  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;

  useEffect(() => {
    const node = overlayRef.current;
    if (!node) return;

    const trap = focusTrap(node, { onEscape: () => void cancelRef.current() });
    return () => trap.destroy();
  }, []);

  async function chooseSingle(index: number) {
    setSelectedIndex(index);
    await submitSelection(index);
  }

  function toggleSelection(index: number) {
    const entry = filteredItems[index];
    if (!entry) {
      return;
    }

    setSelections((prev) => {
      const next = new Set(prev);
      if (next.has(entry.id)) {
        next.delete(entry.id);
      } else {
        next.add(entry.id);
      }
      return next;
    });
  }

  useEffect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (request.canPickMany) {
          void submitSelection();
        } else {
          void chooseSingle(selectedIndex);
        }
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (filteredItems.length === 0) {
          return;
        }
        setSelectedIndex((idx) =>
          idx <= 0 ? filteredItems.length - 1 : idx - 1
        );
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (filteredItems.length === 0) {
          return;
        }
        setSelectedIndex((idx) =>
          idx >= filteredItems.length - 1 ? 0 : idx + 1
        );
        return;
      }

      if (event.key === ' ' && request.canPickMany) {
        event.preventDefault();
        if (filteredItems.length === 0) {
          return;
        }
        toggleSelection(selectedIndex);
      }
    };

    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [request, filteredItems, selectedIndex, selections, submitting]);

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      void cancel();
    }
  }

  return (
    <div
      ref={overlayRef}
      className="quickpick-overlay"
      role="presentation"
      tabIndex={-1}
      onClick={handleOverlayClick}
    >
      <div
        className="quickpick-modal"
        role="dialog"
        aria-modal="true"
        aria-label={request.title ?? 'Quick pick'}
      >
        {request.title && (
          <header>
            <h2>{request.title}</h2>
          </header>
        )}

        <div className="quickpick-input">
          <input
            ref={searchInputRef}
            type="text"
            placeholder={request.placeHolder ?? 'Select an item'}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>

        <ul
          className="quickpick-list"
          role="listbox"
          aria-label={request.title ?? 'Quick pick options'}
        >
          {filteredItems.length === 0 ? (
            <li className="empty">No matches</li>
          ) : (
            filteredItems.map((item, index) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={
                    request.canPickMany
                      ? selections.has(item.id)
                        ? 'checked'
                        : undefined
                      : index === selectedIndex
                        ? 'selected'
                        : undefined
                  }
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() =>
                    request.canPickMany ? toggleSelection(index) : void chooseSingle(index)
                  }
                  role="option"
                  aria-selected={!request.canPickMany && index === selectedIndex}
                  aria-checked={request.canPickMany ? selections.has(item.id) : undefined}
                >
                  <div className="primary-line">
                    <span className="label">{item.label}</span>
                    {item.detail && <span className="detail">{item.detail}</span>}
                  </div>
                  {item.description && <div className="description">{item.description}</div>}
                </button>
              </li>
            ))
          )}
        </ul>

        {request.canPickMany ? (
          <footer>
            <button onClick={() => void submitSelection()} disabled={submitting}>
              Select
            </button>
            <button className="secondary" onClick={() => void cancel()} disabled={submitting}>
              Cancel
            </button>
          </footer>
        ) : (
          <footer>
            <button className="secondary" onClick={() => void cancel()} disabled={submitting}>
              Cancel
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
