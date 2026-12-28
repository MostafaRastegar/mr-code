import { describe, expect, it } from 'vitest';
import { filterVscodeSettingsImport } from './settings-import';
import { syncExtensionSettingsSources } from './extension-settings-registry';
import { settingsStore } from './settings-store';
import { cloneDefaults } from './settings-schema';

const mrcAgentSource = {
  id: 'mrcode.mrc-agent',
  name: 'mrc-agent',
  enabled: true,
  active: true,
  contributes: {
    configuration: {
      properties: {
        'mrc-agent.autoApprove.executeAll': { type: 'boolean', default: false },
      },
    },
  },
};

describe('VS Code settings import filtering', () => {
  it('drops settings for extensions that are not installed in MRCode', () => {
    syncExtensionSettingsSources([mrcAgentSource]);
    const { settings, raw, skippedKeys } = filterVscodeSettingsImport({
      'editor.fontSize': 16,
      'kilocode.model': 'claude',
      'peacock.color': '#123456',
      'mrc-agent.autoApprove.executeAll': true,
      'breadcrumbs.enabled': false,
      'editor.tokenColorCustomizations': { 'editor.foreground': '#ffffff' },
    });

    expect(settings.editor.fontSize).toBe(16);
    expect(settings.extra['mrc-agent.autoApprove.executeAll']).toBe(true);
    expect(settings.extra['breadcrumbs.enabled']).toBe(false);
    expect(settings.extra['editor.tokenColorCustomizations']).toEqual({
      'editor.foreground': '#ffffff',
    });
    expect(settings.extra['kilocode.model']).toBeUndefined();
    expect(settings.extra['peacock.color']).toBeUndefined();
    expect(skippedKeys).toEqual(expect.arrayContaining(['kilocode.model', 'peacock.color']));
    expect(raw['kilocode.model']).toBeUndefined();
    expect(raw['peacock.color']).toBeUndefined();
    expect(raw['editor.fontSize']).toBe(16);
  });

  it('filters nested unsupported extension settings after flattening', () => {
    syncExtensionSettingsSources([mrcAgentSource]);
    const { settings, raw, skippedKeys } = filterVscodeSettingsImport({
      editor: { fontSize: 18 },
      kilocode: { model: 'claude', nested: { key: 1 } },
      mrcode: { python: { languageServer: 'none' } },
    });

    expect(settings.editor.fontSize).toBe(18);
    expect(settings.extra['kilocode.model']).toBeUndefined();
    expect(settings.extra['mrcode.python.languageServer']).toBeUndefined();
    expect(settings.extra['mrc-agent.autoApprove.executeAll']).toBe(undefined);
    expect(skippedKeys).toEqual(
      expect.arrayContaining(['kilocode.model', 'kilocode.nested.key', 'mrcode.python.languageServer'])
    );
    expect(raw['kilocode.model']).toBeUndefined();
    expect(raw['kilocode.nested.key']).toBeUndefined();
  });

  it('only keeps core extra keys when no extensions are installed', () => {
    syncExtensionSettingsSources([]);
    const { settings, skippedKeys } = filterVscodeSettingsImport({
      'mrc-agent.autoApprove.executeAll': true,
      'mrcode.python.languageServer': 'none',
      'editor.stickyScroll.enabled': true,
      'toolbar.hiddenActions': ['undo'],
    });

    expect(settings.extra['mrc-agent.autoApprove.executeAll']).toBeUndefined();
    expect(settings.extra['mrcode.python.languageServer']).toBeUndefined();
    expect(settings.extra['editor.stickyScroll.enabled']).toBe(true);
    expect(settings.extra['toolbar.hiddenActions']).toEqual(['undo']);
    expect(skippedKeys).toHaveLength(2);
  });

  it('keeps supported general, language and editor settings from VS Code', () => {
    syncExtensionSettingsSources([]);
    const { settings, skippedKeys } = filterVscodeSettingsImport({
      'editor.codeActionsOnSave': {
        'source.fixAll': 'explicit',
        'source.organizeImports': 'explicit',
      },
      '[python]': {
        'editor.codeActionsOnSave': {
          'source.fixAll': 'explicit',
          'source.organizeImports': 'explicit',
          'source.removeUnusedImports': 'explicit',
        },
      },
      'workbench.editor.labelFormat': 'medium',
      'workbench.editor.limit.enabled': true,
      'workbench.editor.limit.value': 10,
      'workbench.editor.enablePreviewFromQuickOpen': true,
      'workbench.editor.centeredLayoutFixedWidth': true,
      'json.schemaDownload.enable': true,
      'terminal.integrated.defaultProfile.windows': 'Git Bash',
      'kilocode.model': 'x',
    });

    expect(settings.editor.codeActionsOnSave).toEqual({
      'source.fixAll': 'explicit',
      'source.organizeImports': 'explicit',
    });
    expect(settings.languageOverrides.python).toEqual({
      'editor.codeActionsOnSave': {
        'source.fixAll': 'explicit',
        'source.organizeImports': 'explicit',
        'source.removeUnusedImports': 'explicit',
      },
    });
    expect(settings.workbench.editorLabelFormat).toBe('medium');
    expect(settings.workbench.editorLimitEnabled).toBe(true);
    expect(settings.workbench.editorLimit).toBe(10);
    expect(settings.workbench.editorEnablePreviewFromQuickOpen).toBe(true);
    expect(settings.workbench.centeredLayoutFixedWidth).toBe(true);
    expect(settings.json.schemaDownload).toBe(true);
    expect(settings.terminal.defaultProfile.windows).toBe('Git Bash');
    expect(settings.extra['kilocode.model']).toBeUndefined();
    expect(skippedKeys).toEqual(['kilocode.model']);
  });

  it('prunes previously leaked unsupported keys when extension sources sync', () => {
    syncExtensionSettingsSources([mrcAgentSource]);
    const next = cloneDefaults();
    next.extra['kilocode.model'] = 'claude';
    next.extra['mrc-agent.autoApprove.executeAll'] = true;
    settingsStore.set(next);

    syncExtensionSettingsSources([]);
    const state = settingsStore.getState();
    expect(state.extra['kilocode.model']).toBeUndefined();
    expect(state.extra['mrc-agent.autoApprove.executeAll']).toBeUndefined();
    settingsStore.set(cloneDefaults());
  });
});
