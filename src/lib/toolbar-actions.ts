import { settingsStore } from './settings-store';

const HIDDEN_ACTIONS_KEY = 'toolbar.hiddenActions';

export type HiddenToolbarActions = Record<string, string[]>;

export function getHiddenToolbarActions(): HiddenToolbarActions {
  const value = settingsStore.getState().extra[HIDDEN_ACTIONS_KEY];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: HiddenToolbarActions = {};
  for (const [toolbarId, actions] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(actions)) {
      result[toolbarId] = actions.filter((action): action is string => typeof action === 'string');
    }
  }
  return result;
}

function updateHiddenToolbarActions(
  updater: (current: HiddenToolbarActions) => HiddenToolbarActions
): void {
  settingsStore.update((current) => {
    const next = updater(getHiddenToolbarActions());
    const nextExtra: Record<string, unknown> = { ...current.extra };
    if (Object.keys(next).length === 0) {
      delete nextExtra[HIDDEN_ACTIONS_KEY];
    } else {
      nextExtra[HIDDEN_ACTIONS_KEY] = next;
    }
    return { ...current, extra: nextExtra };
  });
}

export function hideToolbarAction(toolbarId: string, actionId: string): void {
  updateHiddenToolbarActions((current) => {
    const existing = current[toolbarId] ?? [];
    if (existing.includes(actionId)) return current;
    return { ...current, [toolbarId]: [...existing, actionId] };
  });
}

export function resetToolbarMenu(toolbarId: string): void {
  updateHiddenToolbarActions((current) => {
    if (!(toolbarId in current)) return current;
    const next = { ...current };
    delete next[toolbarId];
    return next;
  });
}

export function resetAllToolbarMenus(): void {
  updateHiddenToolbarActions(() => ({}));
}
