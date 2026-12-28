import { describe, expect, it } from 'vitest';
import {
  flattenVscodeJson,
  resolveEditorForFile,
  resolveLanguageScope,
  settingsToExtensionConfig,
  settingsToVscodeJson,
  settingsToVscodeJsonSparse,
  shouldTrimTrailingWhitespace,
  vscodeJsonToSettings,
} from './vscode-settings';
import { isExcludedByRules, matchesGlob } from './glob';

describe('vscode settings conversion', () => {
  it('serializes only modified settings in sparse JSON', () => {
    const settings = vscodeJsonToSettings({
      'editor.fontSize': 16,
      'mrc-agent.binaryPath': '/opt/opencode',
    });
    const sparse = settingsToVscodeJsonSparse(settings);
    expect(sparse['editor.fontSize']).toBe(16);
    expect(sparse['mrc-agent.binaryPath']).toBe('/opt/opencode');
    expect(sparse['editor.tabSize']).toBeUndefined();
    expect(sparse['workbench.colorTheme']).toBeUndefined();
  });

  it('flattens nested VS Code settings so imported values win during merge', () => {
    expect(
      flattenVscodeJson({
        editor: { fontSize: 18, minimap: { enabled: false } },
        'files.exclude': { '**/.git': true },
        '[typescript]': { 'editor.tabSize': 4 },
      })
    ).toEqual({
      'editor.fontSize': 18,
      'editor.minimap.enabled': false,
      'files.exclude': { '**/.git': true },
      '[typescript]': { 'editor.tabSize': 4 },
    });
  });

  it('lets flat VS Code keys override legacy nested MRCode blocks', () => {
    const settings = vscodeJsonToSettings({
      editor: {
        fontSize: 14,
        tabSize: 2,
        formatOnSave: false,
        minimap: true,
      },
      theme: { colorTheme: 'dark' },
      terminal: { fontSize: 14, fontFamily: "'Droid Sans Mono', monospace" },
      git: { autoFetch: false, confirmSync: true },
      'workbench.colorTheme': 'Dark+',
      'editor.fontWeight': '600',
      'editor.tabSize': 2,
      'editor.quickSuggestions': { strings: 'on' },
      'editor.mouseWheelZoom': true,
      'editor.scrollbar.verticalScrollbarSize': 10,
      'editor.scrollbar.horizontalScrollbarSize': 10,
      'editor.scrollbar.vertical': 'visible',
      'editor.scrollbar.horizontal': 'visible',
      'editor.inlineSuggest.enabled': true,
      'editor.codeActionsOnSave': { 'source.fixAll': 'explicit' },
      'editor.tokenColorCustomizations': { variables: '#86bedb' },
      'terminal.integrated.fontFamily': 'monospace',
      'terminal.integrated.mouseWheelScrollSensitivity': 3,
      'git.autofetch': true,
      'workbench.tree.indent': 8,
      'workbench.sideBar.location': 'right',
      'workbench.activityBar.location': 'top',
      'workbench.editor.wrapTabs': true,
      'workbench.colorCustomizations': {
        'editor.background': '#242738',
        'statusBar.background': '#1A1926',
      },
      'files.associations': {
        '*.jsx': 'typescriptreact',
        '*.css': 'tailwindcss',
      },
      'files.exclude': { '**/node_modules': true, 'env*': false },
      'search.exclude': { '**/node_modules': true },
      'json.validate.enable': false,
      'files.watcherExclude': { '**/.git/**': true },
      '[python]': {
        'editor.tabSize': 4,
        'editor.formatOnSave': true,
        'files.trimTrailingWhitespace': true,
      },
      '[typescript]': { 'editor.formatOnSave': true, 'editor.showUnused': true },
      '[typescriptreact]': { 'editor.formatOnSave': true, 'editor.showUnused': true },
      'tailwindCSS.includeLanguages': { plaintext: 'html' },
    });

    expect(settings.editor.fontSize).toBe(14);
    expect(settings.editor.fontWeight).toBe('600');
    expect(settings.editor.mouseWheelZoom).toBe(true);
    expect(settings.editor.scrollbarVertical).toBe('visible');
    expect(settings.editor.scrollbarVerticalSize).toBe(10);
    expect(settings.editor.inlineSuggestEnabled).toBe(true);
    expect(settings.editor.quickSuggestions).toEqual({ strings: 'on' });
    expect(settings.git.autoFetch).toBe(true);
    expect(settings.terminal.fontFamily).toBe('monospace');
    expect(settings.terminal.scrollSensitivity).toBe(3);
    expect(settings.theme.colorTheme).toBe('dark');
    expect(settings.workbench.treeIndent).toBe(8);
    expect(settings.workbench.sideBarLocation).toBe('right');
    expect(settings.workbench.activityBarLocation).toBe('top');
    expect(settings.workbench.wrapTabs).toBe(true);
    expect(settings.workbench.colorCustomizations).toEqual({
      'editor.background': '#242738',
      'statusBar.background': '#1A1926',
    });
    expect(settings.files.associations).toEqual({
      '*.jsx': 'typescriptreact',
      '*.css': 'tailwindcss',
    });
    expect(settings.files.exclude).toEqual({ '**/node_modules': true, 'env*': false });
    expect(settings.search.exclude).toEqual({ '**/node_modules': true });
    expect(settings.json.validate).toBe(false);
    expect(settings.extra['files.watcherExclude']).toEqual({ '**/.git/**': true });
    expect(settings.extra['tailwindCSS.includeLanguages']).toEqual({ plaintext: 'html' });
    expect(settings.editor.codeActionsOnSave).toEqual({
      'source.fixAll': 'explicit',
    });
    expect(settings.extra['editor.tokenColorCustomizations']).toEqual({
      variables: '#86bedb',
    });
    expect(settings.languageOverrides.python).toEqual({
      'editor.tabSize': 4,
      'editor.formatOnSave': true,
      'files.trimTrailingWhitespace': true,
    });
  });

  it('migrates legacy nested MRCode settings including minimap', () => {
    const settings = vscodeJsonToSettings({
      editor: { fontSize: 16, minimap: false, wordWrap: 'on' },
      theme: { colorTheme: 'light' },
      terminal: { fontSize: 16, fontFamily: 'monospace' },
      git: { autoFetch: true, confirmSync: false },
      workbench: { treeIndent: 16, sideBarLocation: 'right' },
    });

    expect(settings.editor.fontSize).toBe(16);
    expect(settings.editor.minimap).toBe(false);
    expect(settings.editor.wordWrap).toBe('on');
    expect(settings.theme.colorTheme).toBe('light');
    expect(settings.terminal.fontSize).toBe(16);
    expect(settings.git.autoFetch).toBe(true);
    expect(settings.git.confirmSync).toBe(false);
    expect(settings.workbench.treeIndent).toBe(16);
    expect(settings.workbench.sideBarLocation).toBe('right');
  });

  it('exports a flat VS Code-compatible JSON without nested legacy blocks', () => {
    const settings = vscodeJsonToSettings({
      'editor.fontSize': 16,
      'editor.tabSize': 4,
      'workbench.colorTheme': 'Default Light+',
      'workbench.sideBar.location': 'right',
      'files.exclude': { '**/.git': true },
      'tailwindCSS.includeLanguages': { plaintext: 'html' },
      '[python]': { 'editor.tabSize': 4 },
    });

    const flat = settingsToVscodeJson(settings);

    expect(flat['editor.fontSize']).toBe(16);
    expect(flat['editor.tabSize']).toBe(4);
    expect(flat['workbench.colorTheme']).toBe('Default Light+');
    expect(flat['workbench.sideBar.location']).toBe('right');
    expect(flat['workbench.activityBar.location']).toBe('default');
    expect(flat['files.exclude']).toEqual({ '**/.git': true });
    expect(flat['tailwindCSS.includeLanguages']).toEqual({ plaintext: 'html' });
    expect(flat['[python]']).toEqual({ 'editor.tabSize': 4 });
    expect(flat).not.toHaveProperty('editor');
    expect(flat).not.toHaveProperty('theme');
    expect(flat).not.toHaveProperty('terminal');
    expect(flat).not.toHaveProperty('git');
    expect(flat).not.toHaveProperty('agent');

    const roundtripped = vscodeJsonToSettings(flat);
    expect(roundtripped.editor.fontSize).toBe(16);
    expect(roundtripped.editor.tabSize).toBe(4);
    expect(roundtripped.theme.colorTheme).toBe('light');
    expect(roundtripped.workbench.sideBarLocation).toBe('right');
    expect(roundtripped.languageOverrides.python).toEqual({ 'editor.tabSize': 4 });
    expect(roundtripped.extra['tailwindCSS.includeLanguages']).toEqual({
      plaintext: 'html',
    });
  });

  it('applies per-language editor and save overrides', () => {
    const settings = vscodeJsonToSettings({
      'editor.tabSize': 2,
      'editor.formatOnSave': false,
      '[python]': {
        'editor.tabSize': 4,
        'editor.insertSpaces': true,
        'editor.formatOnSave': true,
        'editor.autoIndent': 'advanced',
        'files.trimTrailingWhitespace': true,
      },
      '[typescript]': { 'editor.formatOnSave': true },
      '[typescriptreact]': { 'editor.formatOnSave': true, 'editor.showUnused': true },
    });

    const python = resolveEditorForFile(settings, '/repo/main.py', 'python');
    expect(python.tabSize).toBe(4);
    expect(python.formatOnSave).toBe(true);
    expect(python.autoIndent).toBe('advanced');
    expect(shouldTrimTrailingWhitespace(settings, '/repo/main.py', 'python')).toBe(true);

    const typescript = resolveEditorForFile(settings, '/repo/main.ts', 'typescript');
    expect(typescript.tabSize).toBe(2);
    expect(typescript.formatOnSave).toBe(true);
    expect(shouldTrimTrailingWhitespace(settings, '/repo/main.ts', 'typescript')).toBe(false);

    const tsx = resolveEditorForFile(settings, '/repo/App.tsx', 'typescript');
    expect(tsx.formatOnSave).toBe(true);
    expect(tsx.showUnused).toBe(true);

    expect(resolveLanguageScope('python', '/repo/main.py')).toBe('python');
    expect(resolveLanguageScope('typescript', '/repo/App.tsx')).toBe('typescriptreact');
    expect(resolveLanguageScope('javascript', '/repo/App.jsx')).toBe('javascriptreact');
  });

  it('keeps a leaf setting ahead of stale flattened descendants', () => {
    const profiles = JSON.stringify({
      build: { providerID: 'opencode-go', id: 'deepseek-v4.1-flash', variant: 'low' },
    });
    const nested = settingsToExtensionConfig(
      vscodeJsonToSettings({
        'mrc-agent.agentProfiles': profiles,
        'mrc-agent.agentProfiles.build.id': 'stale',
        'mrc-agent.agentProfiles.build.providerID': 'stale',
      })
    );

    expect(nested).toMatchObject({
      'mrc-agent': {
        agentProfiles: profiles,
      },
    });
    expect((nested as Record<string, Record<string, unknown>>)['mrc-agent']).not.toHaveProperty(
      'agentProfiles.build.id'
    );
  });

  it('builds nested configuration for the extension host', () => {
    const settings = vscodeJsonToSettings({
      'editor.fontSize': 15,
      'editor.scrollbar.verticalScrollbarSize': 10,
      'tailwindCSS.includeLanguages': { plaintext: 'html' },
      '[python]': { 'editor.tabSize': 4 },
    });

    expect(settingsToExtensionConfig(settings)).toMatchObject({
      editor: {
        fontSize: 15,
        scrollbar: { verticalScrollbarSize: 10 },
      },
      tailwindCSS: { includeLanguages: { plaintext: 'html' } },
      '[python]': { 'editor.tabSize': 4 },
    });
  });
});

describe('glob matching', () => {
  it('matches nested and root paths', () => {
    expect(matchesGlob('node_modules', '**/node_modules')).toBe(true);
    expect(matchesGlob('packages/app/node_modules/react/index.js', '**/node_modules/**')).toBe(
      true
    );
    expect(matchesGlob('src/index.tsx', '*.tsx')).toBe(true);
    expect(matchesGlob('src/index.ts', '*.tsx')).toBe(false);
    expect(matchesGlob('.vscode/settings.json', '**/.vscode')).toBe(false);
  });

  it('respects false overrides in rule order', () => {
    const rules = {
      '**/node_modules': true,
      'env*': false,
      '**/*.log': true,
    };
    expect(isExcludedByRules('node_modules', rules)).toBe(true);
    expect(isExcludedByRules('env.local', rules)).toBe(false);
    expect(isExcludedByRules('logs/app.log', rules)).toBe(true);
  });
});
