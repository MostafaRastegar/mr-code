import { describe, expect, it } from 'vitest';
import {
  deniedResources,
  isPolicyDenied,
  parseJsonc,
  readConfigPolicies,
  setFeatureEnabledInConfig,
  writeConfigPolicies,
} from './jsonc';

describe('agent JSONC config helpers', () => {
  it('parses comments and trailing commas', () => {
    const source = `{
      // comment
      "model": "provider/model",
      /* block */
      "policies": [
        { "action": "mcp.use", "resource": "browse", "effect": "deny" },
      ],
    }`;
    const parsed = parseJsonc<Record<string, unknown>>(source);
    expect(parsed.model).toBe('provider/model');
    expect(readConfigPolicies(source)).toHaveLength(1);
    expect(parseJsonc('')).toEqual({});
  });

  it('detects exact, wildcard, and glob policy denials', () => {
    const policies = [
      { action: 'mcp.use', resource: 'browse', effect: 'deny' },
      { action: 'skill.use', resource: 'pony*', effect: 'deny' },
      { action: 'plugin.use', resource: '*', effect: 'deny' },
      { action: 'plugin.use', resource: 'rtk', effect: 'allow' },
      { action: 'plugin.use', resource: '/tmp/rtk.ts', effect: 'deny' },
    ];
    expect(isPolicyDenied(policies, 'mcp', 'browse')).toBe(true);
    expect(isPolicyDenied(policies, 'mcp', 'other')).toBe(false);
    expect(isPolicyDenied(policies, 'skill', 'ponytail')).toBe(true);
    expect(isPolicyDenied(policies, 'plugin', 'rtk')).toBe(false);
    expect(isPolicyDenied(policies, 'plugin', 'anything')).toBe(true);
    expect(deniedResources(policies, 'mcp')).toEqual(['browse']);
    expect(deniedResources(policies, 'skill')).toEqual([]);
    expect(deniedResources(policies, 'plugin')).toEqual(['/tmp/rtk.ts']);
  });

  it('adds and removes policy entries while preserving comments and formatting', () => {
    const source = `{
  // Workspace settings
  "model": "provider/model",
  "mcp": {
    "browse": {
      "type": "remote",
      "url": "https://example.test",
    },
  },
}
`;
    const disabled = setFeatureEnabledInConfig(source, 'mcp', 'browse', false);
    expect(disabled).toContain('// Workspace settings');
    expect(disabled).toContain('"model": "provider/model"');
    expect(disabled).toContain('"https://example.test"');
    expect(readConfigPolicies(disabled)).toEqual([
      { action: 'mcp.use', resource: 'browse', effect: 'deny' },
    ]);
    expect(parseJsonc<Record<string, unknown>>(disabled).model).toBe('provider/model');

    const enabled = setFeatureEnabledInConfig(disabled, 'mcp', 'browse', true);
    expect(enabled).toContain('// Workspace settings');
    expect(enabled).toContain('"model": "provider/model"');
    expect(readConfigPolicies(enabled)).toEqual([]);
  });

  it('replaces existing policies without touching surrounding comments', () => {
    const source = `{
  // Before policies
  "policies": [
    { "action": "skill.use", "resource": "ponytail", "effect": "deny" },
  ],
  // After policies
  "model": "provider/model",
}
`;
    const next = setFeatureEnabledInConfig(source, 'skill', 'ponytail', true);
    expect(next).toContain('// Before policies');
    expect(next).toContain('// After policies');
    expect(next).toContain('"model": "provider/model"');
    expect(readConfigPolicies(next)).toEqual([]);
  });

  it('writes policies when config has no trailing comma or is empty', () => {
    const withLastComment = `{
  "model": "provider/model"
  // trailing comment
}
`;
    const written = writeConfigPolicies(withLastComment, [
      { action: 'plugin.use', resource: '/tmp/rtk.ts', effect: 'deny' },
    ]);
    expect(written).toContain('// trailing comment');
    expect(readConfigPolicies(written)).toEqual([
      { action: 'plugin.use', resource: '/tmp/rtk.ts', effect: 'deny' },
    ]);

    const empty = writeConfigPolicies('', [
      { action: 'mcp.use', resource: 'browse', effect: 'deny' },
    ]);
    expect(readConfigPolicies(empty)).toEqual([
      { action: 'mcp.use', resource: 'browse', effect: 'deny' },
    ]);
  });

  it('adds an allow override when a wildcard deny exists', () => {
    const source = `{
  "policies": [
    { "action": "plugin.use", "resource": "*", "effect": "deny" },
  ],
}
`;
    const enabled = setFeatureEnabledInConfig(source, 'plugin', 'rtk', true);
    expect(isPolicyDenied(readConfigPolicies(enabled), 'plugin', 'rtk')).toBe(false);
    expect(isPolicyDenied(readConfigPolicies(enabled), 'plugin', 'other')).toBe(true);
  });
});
