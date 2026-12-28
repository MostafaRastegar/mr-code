import { describe, expect, it } from 'vitest';
import { cloneDefaults } from './settings-schema';
import {
  buildExtensionSettingsSections,
  extensionSettingControl,
  extensionSettingEnumOptions,
  extensionSettingLabel,
  findExtensionSectionForQuery,
  formatExtensionSettingValue,
  getExtensionSettingValue,
  isExtensionSettingModified,
  pruneExtensionDefaultValues,
} from './extension-settings';

describe('extension settings schema', () => {
  it('builds sections from installed extension contribution metadata', () => {
    const sections = buildExtensionSettingsSections([
      {
        id: 'mrcode.example',
        name: 'example',
        version: '1.2.3',
        description: 'Example extension',
        enabled: true,
        active: true,
        contributes: {
          configuration: {
            title: 'Example',
            properties: {
              'example.mode': {
                type: 'string',
                enum: ['ask', 'allow'],
                enumDescriptions: ['Ask first', 'Allow directly'],
                default: 'ask',
                description: 'How to handle requests.',
              },
              'example.enabled': {
                type: 'boolean',
                default: true,
                description: 'Enable the feature.',
              },
            },
          },
        },
      },
      {
        id: 'mrcode.array',
        name: 'array-extension',
        enabled: false,
        contributes: {
          configuration: [
            {
              title: 'Array Extension',
              properties: {
                'array.paths': {
                  type: 'array',
                  items: { type: 'string' },
                  default: [],
                  description: 'Extra paths.',
                },
              },
            },
          ],
        },
      },
    ]);

    expect(sections).toHaveLength(2);
    expect(sections[0].title).toBe('Example');
    expect(sections[0].entries.map((entry) => entry.key)).toEqual([
      'example.enabled',
      'example.mode',
    ]);
    expect(sections[0].entries[1].description).toBe('How to handle requests.');
    expect(sections[0].entries[1].label).toBe('Mode');
    expect(sections[1].title).toBe('Array Extension');
    expect(sections[1].enabled).toBe(false);
    expect(sections[1].entries[0].defaultValue).toEqual([]);
  });

  it('maps schema fields to form controls and enum options', () => {
    expect(extensionSettingControl({ type: 'boolean' })).toBe('boolean');
    expect(extensionSettingControl({ type: 'number' })).toBe('number');
    expect(extensionSettingControl({ type: 'string' })).toBe('string');
    expect(
      extensionSettingControl({ type: 'string', enum: ['a', 'b'], default: 'a' })
    ).toBe('enum');
    expect(
      extensionSettingControl({ type: 'array', items: { type: 'string' } })
    ).toBe('string-array');
    expect(
      extensionSettingControl({ type: 'array', items: { type: 'number' } })
    ).toBe('json');
    expect(extensionSettingControl({ type: 'object' })).toBe('json');

    const options = extensionSettingEnumOptions({
      type: 'string',
      enum: ['off', 'strict'],
      enumDescriptions: ['Disable checks', 'Strict checks'],
    });
    expect(options).toEqual([
      { value: 'off', label: 'off', description: 'Disable checks' },
      { value: 'strict', label: 'strict', description: 'Strict checks' },
    ]);
  });

  it('reads values, detects modifications and formats labels', () => {
    const settings = cloneDefaults();
    expect(getExtensionSettingValue(settings, 'mrcode.python.languageServer', 'basedpyright')).toBe(
      'basedpyright'
    );
    expect(isExtensionSettingModified(settings, 'mrcode.python.languageServer', 'basedpyright')).toBe(
      false
    );
    settings.extra['mrcode.python.languageServer'] = 'none';
    expect(getExtensionSettingValue(settings, 'mrcode.python.languageServer', 'basedpyright')).toBe(
      'none'
    );
    expect(isExtensionSettingModified(settings, 'mrcode.python.languageServer', 'basedpyright')).toBe(
      true
    );
    settings.extra['mrcode.python.analysis.extraPaths'] = ['a', 'b'];
    expect(
      isExtensionSettingModified(settings, 'mrcode.python.analysis.extraPaths', ['a', 'b'])
    ).toBe(false);
    expect(extensionSettingLabel('mrcode.python.analysis.typeCheckingMode')).toBe(
      'Type Checking Mode'
    );
    expect(formatExtensionSettingValue('')).toBe('""');
    expect(formatExtensionSettingValue(false)).toBe('false');
  });

  it('prunes extension overrides that only repeat schema defaults', () => {
    const settings = cloneDefaults();
    settings.extra['mrcode.python.languageServer'] = 'basedpyright';
    settings.extra['mrcode.python.analysis.extraPaths'] = ['custom'];
    const sections = [
      {
        id: 'mrcode.python',
        title: 'Python',
        extensionName: 'python',
        enabled: true,
        active: true,
        entries: [
          {
            key: 'mrcode.python.languageServer',
            property: { type: 'string', default: 'basedpyright' },
            label: 'Language Server',
            defaultValue: 'basedpyright',
          },
          {
            key: 'mrcode.python.analysis.extraPaths',
            property: { type: 'array', default: ['a', 'b'] },
            label: 'Extra Paths',
            defaultValue: ['a', 'b'],
          },
        ],
      },
    ];
    expect(pruneExtensionDefaultValues(settings, sections)).toBe(true);
    expect(settings.extra['mrcode.python.languageServer']).toBeUndefined();
    expect(settings.extra['mrcode.python.analysis.extraPaths']).toEqual(['custom']);
  });

  it('prunes nested extension default leaves without touching customized values', () => {
    const settings = cloneDefaults();
    settings.extra['mrc-agent.autoApprove.readAll'] = false;
    settings.extra['mrc-agent.autoApprove.executeAll'] = true;
    const sections = [
      {
        id: 'mrcode.mrc-agent',
        title: 'Mrc Agent',
        extensionName: 'mrc-agent',
        enabled: true,
        active: true,
        entries: [
          {
            key: 'mrc-agent.autoApprove',
            property: { type: 'object' },
            label: 'Auto Approve',
            defaultValue: { readAll: false, executeAll: false },
          },
        ],
      },
    ];
    expect(pruneExtensionDefaultValues(settings, sections)).toBe(true);
    expect(settings.extra['mrc-agent.autoApprove.readAll']).toBeUndefined();
    expect(settings.extra['mrc-agent.autoApprove.executeAll']).toBe(true);
  });

  it('finds the extension settings tab for @ext queries', () => {
    const sections = buildExtensionSettingsSections([
      {
        id: 'mrcode.python',
        name: 'python',
        contributes: {
          configuration: { title: 'Python', properties: {} },
        },
      },
      {
        id: 'mrcode.python-debugger',
        name: 'python-debugger',
        contributes: {
          configuration: { title: 'Python Debugger', properties: {} },
        },
      },
    ]);
    expect(findExtensionSectionForQuery('@ext:mrcode.python', sections)?.id).toBe(
      'mrcode.python'
    );
    expect(findExtensionSectionForQuery('Python Debugger', sections)?.id).toBe(
      'mrcode.python-debugger'
    );
    expect(findExtensionSectionForQuery('does-not-exist', sections)).toBeUndefined();
  });
});
