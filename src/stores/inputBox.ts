import { writable, get } from '../lib/store';

export interface InputBoxButtonState {
  icon?: any;
  tooltip?: string;
}

export interface InputBoxState {
  id: string;
  prompt?: string;
  placeHolder?: string;
  value?: string;
  password: boolean;
  valueSelection?: [number, number];
  validationMessage?: string;
  title?: string;
  step?: number;
  totalSteps?: number;
  busy: boolean;
  enabled: boolean;
  ignoreFocusOut: boolean;
  buttons: InputBoxButtonState[];
}

interface InputBoxEventData {
  id?: string;
  prompt?: string | null;
  place_holder?: string | null;
  placeholder?: string | null;
  value?: string | null;
  password?: boolean;
  value_selection?: number[] | null;
  validationMessage?: string | null;
  validation_message?: string | null;
  title?: string | null;
  step?: number;
  totalSteps?: number;
  total_steps?: number;
  busy?: boolean;
  enabled?: boolean;
  ignoreFocusOut?: boolean;
  ignore_focus_out?: boolean;
  buttons?: InputBoxButtonState[];
}

const store = writable<InputBoxState | null>(null);

function normalizeState(
  data: InputBoxEventData,
  previous?: InputBoxState | null,
  forceId?: string
): InputBoxState {
  let selection: [number, number] | undefined = previous?.valueSelection;
  if (Array.isArray(data.value_selection) && data.value_selection.length === 2) {
    const [start, end] = data.value_selection;
    if (typeof start === 'number' && typeof end === 'number') {
      selection = [start, end];
    }
  }
  return {
    id: forceId ?? data.id ?? previous?.id ?? '',
    prompt: data.prompt ?? previous?.prompt,
    placeHolder:
      data.place_holder ?? data.placeholder ?? previous?.placeHolder,
    value: data.value ?? previous?.value,
    password: data.password ?? previous?.password ?? false,
    valueSelection: selection,
    validationMessage:
      data.validationMessage ?? data.validation_message ?? previous?.validationMessage,
    title: data.title ?? previous?.title,
    step: data.step ?? previous?.step,
    totalSteps: data.totalSteps ?? data.total_steps ?? previous?.totalSteps,
    busy: data.busy ?? previous?.busy ?? false,
    enabled: data.enabled ?? previous?.enabled ?? true,
    ignoreFocusOut:
      data.ignoreFocusOut ?? data.ignore_focus_out ?? previous?.ignoreFocusOut ?? false,
    buttons: Array.isArray(data.buttons) ? data.buttons : previous?.buttons ?? [],
  };
}

export function showInputBox(data: InputBoxEventData) {
  store.set(normalizeState(data));
}

export function updateInputBox(id: string, state: InputBoxEventData) {
  const current = get(store);
  if (!current || current.id !== id) return;
  store.set(normalizeState(state, current, id));
}

export function clearInputBox() {
  store.set(null);
}

export const inputBoxStore = store;

export default inputBoxStore;
