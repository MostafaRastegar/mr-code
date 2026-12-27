import { writable, get } from '../lib/store';

export interface QuickPickEntry {
  id: number;
  label: string;
  description?: string;
  detail?: string;
  raw: any;
  kind: number;
  picked: boolean;
  alwaysShow?: boolean;
  buttons?: QuickPickButtonState[];
}

export interface QuickPickButtonState {
  icon?: any;
  tooltip?: string;
}

export interface QuickPickState {
  id: string;
  items: QuickPickEntry[];
  canPickMany: boolean;
  placeHolder?: string;
  title?: string;
  matchOnDescription: boolean;
  matchOnDetail: boolean;
  value?: string;
  buttons: QuickPickButtonState[];
  activeIndices: number[];
  selectedIndices: number[];
  busy: boolean;
  enabled: boolean;
  step?: number;
  totalSteps?: number;
  ignoreFocusOut: boolean;
  hostMode: boolean;
}

interface QuickPickEventData {
  id: string;
  items?: any[];
  can_pick_many?: boolean;
  canPickMany?: boolean;
  place_holder?: string | null;
  placeHolder?: string | null;
  title?: string | null;
  match_on_description?: boolean;
  matchOnDescription?: boolean;
  match_on_detail?: boolean;
  matchOnDetail?: boolean;
  value?: string | null;
  buttons?: QuickPickButtonState[];
  active_indices?: number[];
  activeIndices?: number[];
  selected_indices?: number[];
  selectedIndices?: number[];
  busy?: boolean;
  enabled?: boolean;
  step?: number;
  totalSteps?: number;
  total_steps?: number;
  ignoreFocusOut?: boolean;
  ignore_focus_out?: boolean;
  hostMode?: boolean;
  host_mode?: boolean;
}

const store = writable<QuickPickState | null>(null);

function normalizeItem(item: any, index: number): QuickPickEntry {
  if (typeof item === 'string') {
    return {
      id: index,
      label: item,
      raw: item,
      kind: 0,
      picked: false,
    };
  }

  if (item && typeof item === 'object') {
    const label = typeof item.label === 'string' ? item.label : JSON.stringify(item.label ?? '');
    return {
      id: index,
      label,
      description: typeof item.description === 'string' ? item.description : undefined,
      detail: typeof item.detail === 'string' ? item.detail : undefined,
      raw: item,
      kind: typeof item.kind === 'number' ? item.kind : 0,
      picked: Boolean(item.picked),
      alwaysShow: item.alwaysShow,
      buttons: Array.isArray(item.buttons) ? item.buttons : undefined,
    };
  }

  return {
    id: index,
    label: String(item ?? ''),
    raw: item,
    kind: 0,
    picked: false,
  };
}

function normalizeState(
  data: QuickPickEventData,
  previous?: QuickPickState | null,
  forceId?: string
): QuickPickState {
  const items = Array.isArray(data.items) ? data.items : previous?.items?.map((item) => item.raw) ?? [];
  const normalizedItems = items.map((item, index) => normalizeItem(item, index));
  const canPickMany =
    data.can_pick_many ?? data.canPickMany ?? previous?.canPickMany ?? false;
  const activeIndices =
    data.active_indices ??
    data.activeIndices ??
    previous?.activeIndices ??
    normalizedItems
      .map((item, index) => (item.picked ? index : -1))
      .filter((index) => index >= 0);
  const selectedIndices =
    data.selected_indices ??
    data.selectedIndices ??
    previous?.selectedIndices ??
    normalizedItems
      .map((item, index) => (item.picked ? index : -1))
      .filter((index) => index >= 0);
  return {
    id: forceId ?? data.id ?? previous?.id ?? '',
    items: normalizedItems,
    canPickMany,
    placeHolder: data.place_holder ?? data.placeHolder ?? previous?.placeHolder,
    title: data.title ?? previous?.title,
    matchOnDescription:
      data.match_on_description ?? data.matchOnDescription ?? previous?.matchOnDescription ?? false,
    matchOnDetail:
      data.match_on_detail ?? data.matchOnDetail ?? previous?.matchOnDetail ?? false,
    value: data.value ?? previous?.value,
    buttons: Array.isArray(data.buttons) ? data.buttons : previous?.buttons ?? [],
    activeIndices,
    selectedIndices,
    busy: data.busy ?? previous?.busy ?? false,
    enabled: data.enabled ?? previous?.enabled ?? true,
    step: data.step ?? previous?.step,
    totalSteps: data.totalSteps ?? data.total_steps ?? previous?.totalSteps,
    ignoreFocusOut:
      data.ignoreFocusOut ?? data.ignore_focus_out ?? previous?.ignoreFocusOut ?? false,
    hostMode: data.hostMode ?? data.host_mode ?? previous?.hostMode ?? false,
  };
}

export function showQuickPick(data: QuickPickEventData) {
  store.set(normalizeState(data));
}

export function updateQuickPick(id: string, state: QuickPickEventData) {
  const current = get(store);
  if (!current || current.id !== id) return;
  store.set(normalizeState(state, current, id));
}

export function clearQuickPick() {
  store.set(null);
}

export const quickPickStore = store;

export default quickPickStore;
