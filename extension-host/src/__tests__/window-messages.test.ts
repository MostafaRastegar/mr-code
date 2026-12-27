import { WindowAPI, MessageType } from '../api/window';
import { ExtensionHostBridge } from '../bridge';

jest.mock('../bridge');

describe('WindowAPI message overloads', () => {
  let windowApi: WindowAPI;
  let mockBridge: jest.Mocked<ExtensionHostBridge>;

  beforeEach(() => {
    mockBridge = new ExtensionHostBridge() as jest.Mocked<ExtensionHostBridge>;
    mockBridge.send = jest.fn().mockResolvedValue(undefined);
    mockBridge.request = jest.fn();
    windowApi = new WindowAPI(mockBridge);
  });

  it('passes modal options and returns the selected string item', async () => {
    mockBridge.request = jest.fn().mockResolvedValue({ action: 'Open' });
    const result = await windowApi.showInformationMessage(
      'Choose',
      { modal: true, detail: 'More info' },
      'Open',
      'Cancel'
    );
    expect(mockBridge.request).toHaveBeenCalledWith('window-show-message-with-actions', {
      type: MessageType.Info,
      message: 'Choose',
      actions: ['Open', 'Cancel'],
      modal: true,
      detail: 'More info',
    });
    expect(result).toBe('Open');
  });

  it('returns the original MessageItem object for object items', async () => {
    const openItem = { title: 'Open' };
    mockBridge.request = jest.fn().mockResolvedValue({ action: 'Open' });
    const result = await windowApi.showWarningMessage('Warn', openItem, { title: 'Dismiss' });
    expect(mockBridge.send).not.toHaveBeenCalled();
    expect(mockBridge.request).toHaveBeenCalledWith('window-show-message-with-actions', {
      type: MessageType.Warning,
      message: 'Warn',
      actions: ['Open', 'Dismiss'],
      modal: false,
      detail: undefined,
    });
    expect(result).toBe(openItem);
  });

  it('shows a plain message when there are no items and it is not modal', async () => {
    const result = await windowApi.showErrorMessage('Failed');
    expect(mockBridge.send).toHaveBeenCalledWith('window-show-message', {
      type: MessageType.Error,
      message: 'Failed',
      detail: undefined,
    });
    expect(mockBridge.request).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
  });

  it('waits for dismissal for modal messages without items', async () => {
    mockBridge.request = jest.fn().mockResolvedValue({ action: null });
    const result = await windowApi.showInformationMessage('Notice', { modal: true, detail: 'Body' });
    expect(mockBridge.request).toHaveBeenCalledWith('window-show-message-with-actions', {
      type: MessageType.Info,
      message: 'Notice',
      actions: [],
      modal: true,
      detail: 'Body',
    });
    expect(result).toBeUndefined();
  });
});
