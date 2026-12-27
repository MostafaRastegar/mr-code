'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useMemo, useRef, useState } from 'react';

import { clearQuickPick, type QuickPickEntry, type QuickPickState } from '../stores/quickPick';
import { focusTrap } from '../lib/focus-trap';
import './QuickPickModal.css';

export interface QuickPickModalProps {
  request: QuickPickState;
}

function isSeparator(item: QuickPickEntry | undefined): boolean {
  return item?.kind === -1;
}

function matchesFilter(
  item: QuickPickEntry,
  value: string,
  request: QuickPickState
): boolean {
  if (isSeparator(item)) return true;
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

function buttonIconLabel(icon: unknown, tooltip?: string): string {
  if (typeof icon === 'string' && icon.length > 0 && icon.length <= 2) return icon;
  if (icon && typeof icon === 'object' && typeof (icon as any).id === 'string') {
    const id = String((icon as any).id);
    if (id.length <= 2) return id;
  }
  if (tooltip) return tooltip.slice(0, 2);
  return '⋯';
}

export default function QuickPickModal({ request }: QuickPickModalProps) {
  const [filter, setFilter] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [selections, setSelections] = useState<Set<number>>(new Set());

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const submittingRef = useRef(false);
  const lastSyncedValueRef = useRef<string | undefined>(undefined);
  const lastActiveRef = useRef<number | null>(null);

  const filteredItems = useMemo(() => {
    const hasFilter = filter.trim().length > 0;
    return request.items.filter((item) => {
      if (hasFilter && isSeparator(item)) return false;
      if (hasFilter && !matchesFilter(item, filter, request)) return false;
      return true;
    });
  }, [request.items, request.matchOnDescription, request.matchOnDetail, filter]);

  const selectableIndices = useMemo(
    () =>
      filteredItems
        .map((item, index) => (isSeparator(item) ? -1 : index))
        .filter((index) => index >= 0),
    [filteredItems]
  );

  useEffect(() => {
    setFilter(request.value ?? '');
    lastSyncedValueRef.current = request.value ?? '';
    const initialPicked = request.items
      .map((item, index) => (item.picked ? index : -1))
      .filter((index) => index >= 0);
    const initialSelection =
      request.selectedIndices.length > 0 ? request.selectedIndices : initialPicked;
    setSelections(new Set<number>(request.canPickMany ? initialSelection : []));

    if (!request.canPickMany) {
      const preferred =
        request.activeIndices.length > 0
          ? request.activeIndices[0]
          : initialSelection.length > 0
            ? initialSelection[0]
            : request.items.findIndex((item) => !isSeparator(item));
      setSelectedIndex(preferred >= 0 ? preferred : 0);
    } else {
      setSelectedIndex(0);
    }
    setSubmitting(false);
    submittingRef.current = false;
    lastActiveRef.current = null;

    queueMicrotask(() => {
      searchInputRef.current?.focus();
    });
  }, [request.id]);

  useEffect(() => {
    if (
      typeof request.value === 'string' &&
      request.value !== lastSyncedValueRef.current
    ) {
      lastSyncedValueRef.current = request.value;
      setFilter(request.value);
    }
  }, [request.value]);

  useEffect(() => {
    setSelectedIndex((prev) => {
      if (prev >= filteredItems.length) {
        return filteredItems.length > 0 ? Math.max(0, filteredItems.length - 1) : 0;
      }
      return prev;
    });
  }, [filteredItems.length]);

  useEffect(() => {
    const current = filteredItems[selectedIndex];
    if (isSeparator(current) && selectableIndices.length > 0) {
      setSelectedIndex(selectableIndices[0]);
    }
  }, [filteredItems, selectedIndex, selectableIndices]);

  useEffect(() => {
    const entry = filteredItems[selectedIndex];
    if (!request.hostMode || !entry || isSeparator(entry)) return;
    if (lastActiveRef.current === entry.id) return;
    lastActiveRef.current = entry.id;
    invoke('window_quick_pick_active', {
      requestId: request.id,
      indices: [entry.id],
    }).catch(() => {});
  }, [filteredItems, selectedIndex, request.hostMode, request.id]);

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
        const selectedEntries = request.items.filter((item) => selections.has(item.id));
        const indices = Array.from(selections)
          .filter((index) => Boolean(request.items[index]))
          .sort((left, right) => left - right);
        const selection = request.hostMode
          ? { indices }
          : selectedEntries.length > 0
            ? selectedEntries.map((item) => item.raw)
            : null;
        await invoke('window_quick_pick_select', {
          requestId: request.id,
          selection,
        });
      } else {
        let index = indexOverride ?? selectedIndex;
        if (isSeparator(filteredItems[index])) {
          const next = selectableIndices.find((candidate) => candidate >= index);
          index = next ?? selectableIndices[0] ?? index;
        }
        const entry = filteredItems[index];
        const selection = entry
          ? request.hostMode
            ? { indices: [entry.id] }
            : entry.raw
          : null;
        await invoke('window_quick_pick_select', {
          requestId: request.id,
          selection,
        });
      }
    } catch (error) {
      console.error('[QuickPickModal] Failed to resolve quick pick:', error);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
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
      submittingRef.current = false;
      setSubmitting(false);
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
    if (!entry || isSeparator(entry)) {
      return;
    }

    setSelections((prev) => {
      const next = new Set(prev);
      if (next.has(entry.id)) {
        next.delete(entry.id);
      } else {
        next.add(entry.id);
      }
      if (request.hostMode) {
        const indices = Array.from(next)
          .filter((itemIndex) => Boolean(request.items[itemIndex]))
          .sort((left, right) => left - right);
        void invoke('window_quick_pick_selection', {
          requestId: request.id,
          indices,
        }).catch(() => {});
      }
      return next;
    });
  }

  function moveSelection(direction: 1 | -1) {
    if (selectableIndices.length === 0) return;
    const currentPosition = selectableIndices.indexOf(selectedIndex);
    const nextPosition =
      currentPosition === -1
        ? 0
        : (currentPosition + direction + selectableIndices.length) % selectableIndices.length;
    setSelectedIndex(selectableIndices[nextPosition]);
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
        moveSelection(-1);
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveSelection(1);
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
  }, [request, filteredItems, selectedIndex, selections, submitting, selectableIndices]);

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      void cancel();
    }
  }

  function handleFilterChange(value: string) {
    setFilter(value);
    lastSyncedValueRef.current = value;
    invoke('window_quick_pick_value', {
      requestId: request.id,
      value,
    }).catch(() => {});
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

        <div className="quickpick-input-row">
          <div className="quickpick-input">
            <input
              ref={searchInputRef}
              type="text"
              placeholder={request.placeHolder ?? 'Select an item'}
              value={filter}
              disabled={!request.enabled}
              onChange={(e) => handleFilterChange(e.target.value)}
            />
          </div>
          {request.buttons.length > 0 && (
            <div className="quickpick-buttons">
              {request.buttons.map((button, index) => (
                <button
                  key={index}
                  type="button"
                  className="quickpick-button"
                  title={button.tooltip}
                  aria-label={button.tooltip || `Button ${index + 1}`}
                  disabled={!request.enabled}
                  onClick={() => {
                    invoke('window_quick_pick_button', {
                      requestId: request.id,
                      buttonIndex: index,
                    }).catch(() => {});
                  }}
                >
                  {buttonIconLabel(button.icon, button.tooltip)}
                </button>
              ))}
            </div>
          )}
        </div>

        <ul
          className={`quickpick-list${request.busy ? ' busy' : ''}`}
          role="listbox"
          aria-label={request.title ?? 'Quick pick options'}
          aria-busy={request.busy}
        >
          {filteredItems.length === 0 ? (
            <li className="empty">No matches</li>
          ) : (
            filteredItems.map((item, index) => {
              if (isSeparator(item)) {
                return (
                  <li key={item.id} className="quickpick-separator" role="separator">
                    <span>{item.label}</span>
                  </li>
                );
              }
              return (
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
                    disabled={!request.enabled}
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
              );
            })
          )}
        </ul>

        {request.canPickMany ? (
          <footer>
            <button
              onClick={() => void submitSelection()}
              disabled={submitting || !request.enabled}
            >
              Select
            </button>
            <button
              className="secondary"
              onClick={() => void cancel()}
              disabled={submitting}
            >
              Cancel
            </button>
          </footer>
        ) : (
          <footer>
            <button
              className="secondary"
              onClick={() => void cancel()}
              disabled={submitting}
            >
              Cancel
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
