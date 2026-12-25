import { writable } from './store';

export const ACTIVITY_BAR_ORDER_STORAGE_KEY = 'mrcode-activity-bar-order-v1';

export type ActivityDropPosition = 'before' | 'after';

export interface OrderableActivity {
  id: string;
  priority?: number;
}

export function sanitizeActivityBarOrder(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const order: string[] = [];
  const seen = new Set<string>();
  for (const value of input) {
    if (typeof value !== 'string' || !value || seen.has(value)) continue;
    seen.add(value);
    order.push(value);
  }
  return order;
}

function loadActivityBarOrder(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ACTIVITY_BAR_ORDER_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeActivityBarOrder(JSON.parse(raw));
  } catch {
    return [];
  }
}

function saveActivityBarOrder(order: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ACTIVITY_BAR_ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    // ignore persistence failure
  }
}

export function sortOrderedActivities<T extends OrderableActivity>(
  items: T[],
  order: string[]
): T[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const leftRank = rank.get(left.item.id);
      const rightRank = rank.get(right.item.id);
      if (leftRank !== undefined && rightRank !== undefined) return leftRank - rightRank;
      if (leftRank !== undefined) return -1;
      if (rightRank !== undefined) return 1;
      const priorityDiff = (right.item.priority ?? 0) - (left.item.priority ?? 0);
      if (priorityDiff !== 0) return priorityDiff;
      return left.index - right.index;
    })
    .map((entry) => entry.item);
}

export function reorderActivityIds(
  ids: string[],
  sourceId: string,
  targetId: string,
  position: ActivityDropPosition
): string[] {
  if (sourceId === targetId) return ids;
  if (!ids.includes(sourceId) || !ids.includes(targetId)) return ids;
  const next = ids.filter((id) => id !== sourceId);
  const targetIndex = next.indexOf(targetId);
  next.splice(position === 'before' ? targetIndex : targetIndex + 1, 0, sourceId);
  return next;
}

function createActivityBarOrderStore() {
  const { subscribe, getState, set } = writable<string[]>(loadActivityBarOrder());

  const setOrder = (order: string[]) => {
    const next = sanitizeActivityBarOrder(order);
    saveActivityBarOrder(next);
    set(next);
  };

  return {
    subscribe,
    getState,
    setOrder,
    reset: () => setOrder([]),
  };
}

export const activityBarOrderStore = createActivityBarOrderStore();
