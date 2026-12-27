/**
 * Progress and QuickInput APIs
 *
 * Progress notifications and advanced input controls
 */

import { ExtensionHostBridge } from '../bridge';
import {
  Event,
  EventEmitter,
  Disposable,
} from './events';
import {
  ProgressOptions,
  Progress,
  ProgressLocation,
  QuickPickItem,
  QuickPickItemButtonEvent,
  QuickInputButton,
  QuickPickItemKind,
  InputBoxOptions,
  QuickPickOptions,
  CancellationToken,
  CancellationTokenSource,
} from './common';
import { Uri } from './uri';

// Re-export types and classes from common for convenience
export { QuickPickItem, QuickInputButton, ProgressOptions, Progress, ProgressLocation, InputBoxOptions, QuickPickOptions };

let quickPickCounter = 0;
let inputBoxCounter = 0;

function serializeButton(button: QuickInputButton): Record<string, unknown> {
  let icon: unknown = button?.iconPath;
  if (icon instanceof Uri) {
    icon = icon.toString();
  } else if (Uri.isUri(icon)) {
    icon = (icon as Uri).toString();
  } else if (icon && typeof icon === 'object') {
    const record = icon as Record<string, unknown>;
    if (typeof record.id === 'string') {
      icon = { id: record.id, color: record.color };
    } else if (record.light || record.dark) {
      const pick = (record.dark || record.light) as unknown;
      icon = typeof pick === 'string' ? pick : (pick as { toString?: () => string })?.toString?.();
    }
  }
  return {
    icon,
    tooltip: button?.tooltip,
  };
}

// QuickPick
export class QuickPick<T extends QuickPickItem> extends Disposable {
  get value(): string { return ''; }
  set value(val: string) {}
  get placeholder(): string | undefined { return undefined; }
  set placeholder(val: string | undefined) {}
  readonly onDidChangeValue!: Event<string>;
  readonly onDidAccept!: Event<void>;
  readonly onDidHide!: Event<void>;
  get buttons(): readonly QuickInputButton[] { return []; }
  set buttons(val: readonly QuickInputButton[]) {}
  readonly onDidTriggerButton!: Event<QuickInputButton>;
  get items(): readonly T[] { return []; }
  set items(val: readonly T[]) {}
  get canSelectMany(): boolean { return false; }
  set canSelectMany(val: boolean) {}
  get matchOnDescription(): boolean { return false; }
  set matchOnDescription(val: boolean) {}
  get matchOnDetail(): boolean { return false; }
  set matchOnDetail(val: boolean) {}
  get activeItems(): readonly T[] { return []; }
  set activeItems(val: readonly T[]) {}
  readonly onDidChangeActive!: Event<readonly T[]>;
  get selectedItems(): readonly T[] { return []; }
  set selectedItems(val: readonly T[]) {}
  readonly onDidChangeSelection!: Event<readonly T[]>;
  readonly onDidTriggerItemButton!: Event<QuickPickItemButtonEvent<T>>;
  get title(): string | undefined { return undefined; }
  set title(val: string | undefined) {}
  get step(): number | undefined { return undefined; }
  set step(val: number | undefined) {}
  get totalSteps(): number | undefined { return undefined; }
  set totalSteps(val: number | undefined) {}
  get enabled(): boolean { return true; }
  set enabled(val: boolean) {}
  get busy(): boolean { return false; }
  set busy(val: boolean) {}
  get ignoreFocusOut(): boolean { return false; }
  set ignoreFocusOut(val: boolean) {}
  show(): void {}
  hide(): void {}
}

class QuickPickImpl<T extends QuickPickItem> extends QuickPick<T> {
  private _value = '';
  private _placeholder?: string;
  private _items: T[] = [];
  private _activeItems: T[] = [];
  private _selectedItems: T[] = [];
  private _title?: string;
  private _step?: number;
  private _totalSteps?: number;
  private _enabled = true;
  private _busy = false;
  private _ignoreFocusOut = false;
  private _canSelectMany = false;
  private _matchOnDescription = false;
  private _matchOnDetail = false;
  private _buttons: QuickInputButton[] = [];

  private _onDidChangeValue = new EventEmitter<string>();
  private _onDidAccept = new EventEmitter<void>();
  private _onDidHide = new EventEmitter<void>();
  private _onDidTriggerButton = new EventEmitter<QuickInputButton>();
  private _onDidChangeActive = new EventEmitter<readonly T[]>();
  private _onDidChangeSelection = new EventEmitter<readonly T[]>();
  private _onDidTriggerItemButton = new EventEmitter<QuickPickItemButtonEvent<T>>();
  private _visible = false;
  private requestId = `quickpick_${Date.now()}_${++quickPickCounter}`;

  readonly onDidChangeValue = this._onDidChangeValue.event;
  readonly onDidAccept = this._onDidAccept.event;
  readonly onDidHide = this._onDidHide.event;
  readonly onDidTriggerButton = this._onDidTriggerButton.event;
  readonly onDidChangeActive = this._onDidChangeActive.event;
  readonly onDidChangeSelection = this._onDidChangeSelection.event;
  readonly onDidTriggerItemButton = this._onDidTriggerItemButton.event;

  constructor(private bridge: ExtensionHostBridge) {
    super();
    this.bridge.on('quickPickValueChanged', (data: any) => {
      if (!this._visible || data?.requestId !== this.requestId) return;
      const next = typeof data?.value === 'string' ? data.value : '';
      this._value = next;
      this._onDidChangeValue.fire(next);
    });
    this.bridge.on('quickPickActiveChanged', (data: any) => {
      if (!this._visible || data?.requestId !== this.requestId) return;
      const indices = Array.isArray(data?.indices) ? data.indices : [];
      const active = indices
        .map((index: number) => this._items[index])
        .filter((item: T | undefined): item is T => Boolean(item));
      this._activeItems = active;
      this._onDidChangeActive.fire(active);
    });
    this.bridge.on('quickPickSelectionChanged', (data: any) => {
      if (!this._visible || data?.requestId !== this.requestId) return;
      const indices = Array.isArray(data?.indices) ? data.indices : [];
      const selected = indices
        .map((index: number) => this._items[index])
        .filter((item: T | undefined): item is T => Boolean(item));
      this._selectedItems = selected;
      this._onDidChangeSelection.fire(selected);
    });
    this.bridge.on('quickPickButtonTriggered', (data: any) => {
      if (!this._visible || data?.requestId !== this.requestId) return;
      const buttonIndex = Number(data?.buttonIndex);
      if (Number.isInteger(buttonIndex) && this._buttons[buttonIndex]) {
        this._onDidTriggerButton.fire(this._buttons[buttonIndex]);
      }
    });
    this.bridge.on('quickPickItemButtonTriggered', (data: any) => {
      if (!this._visible || data?.requestId !== this.requestId) return;
      const itemIndex = Number(data?.itemIndex);
      const buttonIndex = Number(data?.buttonIndex);
      const item = Number.isInteger(itemIndex) ? this._items[itemIndex] : undefined;
      const buttons = Array.isArray((item as any)?.buttons) ? (item as any).buttons : [];
      const button = Number.isInteger(buttonIndex) ? buttons[buttonIndex] : undefined;
      if (item && button) {
        this._onDidTriggerItemButton.fire({ item, button });
      }
    });
  }

  get value(): string {
    return this._value;
  }

  set value(val: string) {
    const next = typeof val === 'string' ? val : String(val ?? '');
    if (next === this._value) return;
    this._value = next;
    this._onDidChangeValue.fire(next);
    this.sendStateUpdate();
  }

  get placeholder(): string | undefined {
    return this._placeholder;
  }

  set placeholder(val: string | undefined) {
    if (this._placeholder === val) return;
    this._placeholder = val;
    this.sendStateUpdate();
  }

  get items(): readonly T[] {
    return this._items;
  }

  set items(val: readonly T[]) {
    this._items = Array.isArray(val) ? [...val] : [];
    this.sendStateUpdate();
  }

  get activeItems(): readonly T[] {
    return this._activeItems;
  }

  set activeItems(val: readonly T[]) {
    this._activeItems = Array.isArray(val) ? [...val] : [];
    this._onDidChangeActive.fire(val);
    this.sendStateUpdate();
  }

  get selectedItems(): readonly T[] {
    return this._selectedItems;
  }

  set selectedItems(val: readonly T[]) {
    this._selectedItems = Array.isArray(val) ? [...val] : [];
    this._onDidChangeSelection.fire(val);
    this.sendStateUpdate();
  }

  get title(): string | undefined {
    return this._title;
  }

  set title(val: string | undefined) {
    if (this._title === val) return;
    this._title = val;
    this.sendStateUpdate();
  }

  get step(): number | undefined {
    return this._step;
  }

  set step(val: number | undefined) {
    if (this._step === val) return;
    this._step = val;
    this.sendStateUpdate();
  }

  get totalSteps(): number | undefined {
    return this._totalSteps;
  }

  set totalSteps(val: number | undefined) {
    if (this._totalSteps === val) return;
    this._totalSteps = val;
    this.sendStateUpdate();
  }

  get enabled(): boolean {
    return this._enabled;
  }

  set enabled(val: boolean) {
    if (this._enabled === val) return;
    this._enabled = val;
    this.sendStateUpdate();
  }

  get busy(): boolean {
    return this._busy;
  }

  set busy(val: boolean) {
    if (this._busy === val) return;
    this._busy = val;
    this.sendStateUpdate();
  }

  get ignoreFocusOut(): boolean {
    return this._ignoreFocusOut;
  }

  set ignoreFocusOut(val: boolean) {
    if (this._ignoreFocusOut === val) return;
    this._ignoreFocusOut = val;
    this.sendStateUpdate();
  }

  get canSelectMany(): boolean {
    return this._canSelectMany;
  }

  set canSelectMany(val: boolean) {
    if (this._canSelectMany === val) return;
    this._canSelectMany = val;
    this.sendStateUpdate();
  }

  get matchOnDescription(): boolean {
    return this._matchOnDescription;
  }

  set matchOnDescription(val: boolean) {
    if (this._matchOnDescription === val) return;
    this._matchOnDescription = val;
    this.sendStateUpdate();
  }

  get matchOnDetail(): boolean {
    return this._matchOnDetail;
  }

  set matchOnDetail(val: boolean) {
    if (this._matchOnDetail === val) return;
    this._matchOnDetail = val;
    this.sendStateUpdate();
  }

  get buttons(): readonly QuickInputButton[] {
    return this._buttons;
  }

  set buttons(val: readonly QuickInputButton[]) {
    this._buttons = Array.isArray(val) ? [...val] : [];
    this.sendStateUpdate();
  }

  show(): void {
    if (this._visible) {
      return;
    }
    this._visible = true;
    void this.present();
  }

  hide(): void {
    if (!this._visible) {
      return;
    }
    this._visible = false;
    this._onDidHide.fire();
  }

  dispose(): void {
    this.hide();
    this._onDidChangeValue.dispose();
    this._onDidAccept.dispose();
    this._onDidHide.dispose();
    this._onDidTriggerButton.dispose();
    this._onDidChangeActive.dispose();
    this._onDidChangeSelection.dispose();
    this._onDidTriggerItemButton.dispose();
  }

  private serializeItems(): Record<string, unknown>[] {
    return this._items.map((item) => ({
      label: item.label,
      description: item.description,
      detail: (item as any).detail,
      picked: (item as any).picked,
      alwaysShow: (item as any).alwaysShow,
      kind: typeof (item as any).kind === 'number' ? (item as any).kind : QuickPickItemKind.Default,
      buttons: Array.isArray((item as any).buttons)
        ? (item as any).buttons.map(serializeButton)
        : undefined,
    }));
  }

  private buildState(): Record<string, unknown> {
    return {
      value: this._value,
      items: this.serializeItems(),
      buttons: this._buttons.map(serializeButton),
      activeIndices: this._activeItems
        .map((item) => this._items.indexOf(item))
        .filter((index) => index >= 0),
      selectedIndices: this._selectedItems
        .map((item) => this._items.indexOf(item))
        .filter((index) => index >= 0),
      canPickMany: this._canSelectMany,
      matchOnDescription: this._matchOnDescription,
      matchOnDetail: this._matchOnDetail,
      placeHolder: this._placeholder,
      title: this._title,
      step: this._step,
      totalSteps: this._totalSteps,
      enabled: this._enabled,
      busy: this._busy,
      ignoreFocusOut: this._ignoreFocusOut,
      hostMode: true,
    };
  }

  private sendStateUpdate(): void {
    if (!this._visible) return;
    void this.bridge
      .send('window-update-quick-pick', {
        requestId: this.requestId,
        state: this.buildState(),
      })
      .catch((error: unknown) => {
        console.warn('[QuickPick] Failed to update state:', error);
      });
  }

  private async present(): Promise<void> {
    try {
      const serializedItems = this.serializeItems();
      const response = (await this.bridge.request('window-show-quick-pick', {
        requestId: this.requestId,
        items: serializedItems,
        options: this.buildState(),
      })) as { selected?: any } | null;

      if (response && response.selected) {
        if (Array.isArray(response.selected?.indices)) {
          const matched = (response.selected.indices as number[])
            .map((index) => this._items[index])
            .filter((item): item is T => Boolean(item));
          if (this._canSelectMany) {
            this._selectedItems = matched;
            this._onDidChangeSelection.fire(matched);
          } else if (matched.length > 0) {
            this._selectedItems = [matched[0]];
            this._onDidChangeSelection.fire(this._selectedItems);
          }
          if (this._canSelectMany || matched.length > 0) {
            this._onDidAccept.fire();
          }
        } else {
          const selections = Array.isArray(response.selected)
            ? response.selected
            : [response.selected];
          const labels = selections
            .map((entry: any) => (typeof entry === 'string' ? entry : entry?.label))
            .filter(Boolean);
          const matched = this._items.filter((item) => labels.includes(item.label));
          if (this._canSelectMany) {
            this._selectedItems = matched;
            this._onDidChangeSelection.fire(matched);
          } else if (matched.length > 0) {
            this._selectedItems = [matched[0]];
            this._onDidChangeSelection.fire(this._selectedItems);
          }
          if (this._canSelectMany || matched.length > 0) {
            this._onDidAccept.fire();
          }
        }
      }
    } catch (error) {
      console.error('[QuickPick] Failed to show quick pick:', error);
    } finally {
      this.hide();
    }
  }
}

// InputBox
export class InputBox extends Disposable {
  get value(): string { return ''; }
  set value(val: string) {}
  get placeholder(): string | undefined { return undefined; }
  set placeholder(val: string | undefined) {}
  get password(): boolean { return false; }
  set password(val: boolean) {}
  readonly onDidChangeValue!: Event<string>;
  readonly onDidAccept!: Event<void>;
  readonly onDidHide!: Event<void>;
  get buttons(): readonly QuickInputButton[] { return []; }
  set buttons(val: readonly QuickInputButton[]) {}
  readonly onDidTriggerButton!: Event<QuickInputButton>;
  get prompt(): string | undefined { return undefined; }
  set prompt(val: string | undefined) {}
  get validationMessage(): string | undefined { return undefined; }
  set validationMessage(val: string | undefined) {}
  get title(): string | undefined { return undefined; }
  set title(val: string | undefined) {}
  get step(): number | undefined { return undefined; }
  set step(val: number | undefined) {}
  get totalSteps(): number | undefined { return undefined; }
  set totalSteps(val: number | undefined) {}
  get enabled(): boolean { return true; }
  set enabled(val: boolean) {}
  get busy(): boolean { return false; }
  set busy(val: boolean) {}
  get ignoreFocusOut(): boolean { return false; }
  set ignoreFocusOut(val: boolean) {}
  show(): void {}
  hide(): void {}
}

class InputBoxImpl extends InputBox {
  private _value = '';
  private _placeholder?: string;
  private _password = false;
  private _prompt?: string;
  private _validationMessage?: string;
  private _title?: string;
  private _step?: number;
  private _totalSteps?: number;
  private _enabled = true;
  private _busy = false;
  private _ignoreFocusOut = false;
  private _buttons: QuickInputButton[] = [];
  private _visible = false;
  private requestId = `inputbox_${Date.now()}_${++inputBoxCounter}`;

  private _onDidChangeValue = new EventEmitter<string>();
  private _onDidAccept = new EventEmitter<void>();
  private _onDidHide = new EventEmitter<void>();
  private _onDidTriggerButton = new EventEmitter<QuickInputButton>();

  readonly onDidChangeValue = this._onDidChangeValue.event;
  readonly onDidAccept = this._onDidAccept.event;
  readonly onDidHide = this._onDidHide.event;
  readonly onDidTriggerButton = this._onDidTriggerButton.event;

  constructor(private bridge: ExtensionHostBridge) {
    super();
    this.bridge.on('inputBoxValueChanged', (data: any) => {
      if (!this._visible || data?.requestId !== this.requestId) return;
      const next = typeof data?.value === 'string' ? data.value : '';
      if (next === this._value) return;
      this._value = next;
      this._onDidChangeValue.fire(next);
    });
    this.bridge.on('inputBoxButtonTriggered', (data: any) => {
      if (!this._visible || data?.requestId !== this.requestId) return;
      const buttonIndex = Number(data?.buttonIndex);
      if (Number.isInteger(buttonIndex) && this._buttons[buttonIndex]) {
        this._onDidTriggerButton.fire(this._buttons[buttonIndex]);
      }
    });
  }

  get value(): string {
    return this._value;
  }

  set value(val: string) {
    const next = typeof val === 'string' ? val : String(val ?? '');
    if (next === this._value) return;
    this._value = next;
    this._onDidChangeValue.fire(next);
    this.sendStateUpdate();
  }

  get placeholder(): string | undefined {
    return this._placeholder;
  }

  set placeholder(val: string | undefined) {
    if (this._placeholder === val) return;
    this._placeholder = val;
    this.sendStateUpdate();
  }

  get password(): boolean {
    return this._password;
  }

  set password(val: boolean) {
    if (this._password === val) return;
    this._password = val;
    this.sendStateUpdate();
  }

  get prompt(): string | undefined {
    return this._prompt;
  }

  set prompt(val: string | undefined) {
    if (this._prompt === val) return;
    this._prompt = val;
    this.sendStateUpdate();
  }

  get validationMessage(): string | undefined {
    return this._validationMessage;
  }

  set validationMessage(val: string | undefined) {
    if (this._validationMessage === val) return;
    this._validationMessage = val;
    this.sendStateUpdate();
  }

  get title(): string | undefined {
    return this._title;
  }

  set title(val: string | undefined) {
    if (this._title === val) return;
    this._title = val;
    this.sendStateUpdate();
  }

  get step(): number | undefined {
    return this._step;
  }

  set step(val: number | undefined) {
    if (this._step === val) return;
    this._step = val;
    this.sendStateUpdate();
  }

  get totalSteps(): number | undefined {
    return this._totalSteps;
  }

  set totalSteps(val: number | undefined) {
    if (this._totalSteps === val) return;
    this._totalSteps = val;
    this.sendStateUpdate();
  }

  get enabled(): boolean {
    return this._enabled;
  }

  set enabled(val: boolean) {
    if (this._enabled === val) return;
    this._enabled = val;
    this.sendStateUpdate();
  }

  get busy(): boolean {
    return this._busy;
  }

  set busy(val: boolean) {
    if (this._busy === val) return;
    this._busy = val;
    this.sendStateUpdate();
  }

  get ignoreFocusOut(): boolean {
    return this._ignoreFocusOut;
  }

  set ignoreFocusOut(val: boolean) {
    if (this._ignoreFocusOut === val) return;
    this._ignoreFocusOut = val;
    this.sendStateUpdate();
  }

  get buttons(): readonly QuickInputButton[] {
    return this._buttons;
  }

  set buttons(val: readonly QuickInputButton[]) {
    this._buttons = Array.isArray(val) ? [...val] : [];
    this.sendStateUpdate();
  }

  show(): void {
    if (this._visible) return;
    this._visible = true;
    void this.present();
  }

  hide(): void {
    if (!this._visible) return;
    this._visible = false;
    this._onDidHide.fire();
  }

  dispose(): void {
    this.hide();
    this._onDidChangeValue.dispose();
    this._onDidAccept.dispose();
    this._onDidHide.dispose();
    this._onDidTriggerButton.dispose();
  }

  private buildState(): Record<string, unknown> {
    return {
      value: this._value,
      placeholder: this._placeholder,
      password: this._password,
      prompt: this._prompt,
      validationMessage: this._validationMessage,
      title: this._title,
      step: this._step,
      totalSteps: this._totalSteps,
      enabled: this._enabled,
      busy: this._busy,
      ignoreFocusOut: this._ignoreFocusOut,
      buttons: this._buttons.map(serializeButton),
    };
  }

  private sendStateUpdate(): void {
    if (!this._visible) return;
    void this.bridge
      .send('window-update-input-box', {
        requestId: this.requestId,
        state: this.buildState(),
      })
      .catch((error: unknown) => {
        console.warn('[InputBox] Failed to update state:', error);
      });
  }

  private async present(): Promise<void> {
    try {
      const response = (await this.bridge.request('window-show-input-box', {
        requestId: this.requestId,
        ...this.buildState(),
      })) as { value?: string } | null;

      if (response && typeof response.value === 'string') {
        if (response.value !== this._value) {
          this._value = response.value;
          this._onDidChangeValue.fire(response.value);
        }
        this._onDidAccept.fire();
      }
    } catch (error) {
      console.error('[InputBox] Failed to show input box:', error);
    } finally {
      this.hide();
    }
  }
}

// Progress API
export class ProgressAPI {
  private progressTokens = new Map<string, CancellationTokenSource>();

  constructor(private bridge: ExtensionHostBridge) {
    this.bridge.on('progressCancelled', (data: any) => {
      const progressId = typeof data?.progressId === 'string' ? data.progressId : '';
      const source = progressId ? this.progressTokens.get(progressId) : undefined;
      if (source) {
        source.cancel();
      }
    });
  }

  async withProgress<R>(
    options: ProgressOptions,
    task: (progress: Progress<{ message?: string; increment?: number }>, token: CancellationToken) => Promise<R>
  ): Promise<R> {
    const progressId = `progress_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    const progress: Progress<{ message?: string; increment?: number }> = {
      report: (value) => {
        void this.bridge
          .send('reportProgress', {
            progressId,
            ...value
          })
          .catch(() => {});
      }
    };

    const tokenSource = new CancellationTokenSource();
    this.progressTokens.set(progressId, tokenSource);
    const token: CancellationToken = tokenSource.token;

    void this.bridge
      .send('startProgress', {
        progressId,
        location: typeof options.location === 'object' ? 'view' : options.location,
        viewId: typeof options.location === 'object' ? (options.location as any).viewId : undefined,
        title: options.title,
        cancellable: options.cancellable
      })
      .catch(() => {});

    try {
      const result = await task(progress, token);
      void this.bridge.send('endProgress', { progressId }).catch(() => {});
      this.progressTokens.delete(progressId);
      tokenSource.dispose();
      return result;
    } catch (error) {
      void this.bridge.send('endProgress', { progressId }).catch(() => {});
      this.progressTokens.delete(progressId);
      tokenSource.dispose();
      throw error;
    }
  }

  createQuickPick<T extends QuickPickItem>(): QuickPick<T> {
    return new QuickPickImpl<T>(this.bridge);
  }

  createInputBox(): InputBox {
    return new InputBoxImpl(this.bridge);
  }
}
