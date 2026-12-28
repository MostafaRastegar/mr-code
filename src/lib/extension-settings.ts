import type { Settings } from './settings-schema';

export interface ExtensionConfigurationProperty {
  type?: string | string[];
  default?: unknown;
  description?: string;
  markdownDescription?: string;
  enum?: unknown[];
  enumDescriptions?: string[];
  minimum?: number;
  maximum?: number;
  items?: { type?: string; enum?: unknown[] } | null;
  scope?: string;
  [key: string]: unknown;
}

export interface ExtensionConfigurationSchema {
  title?: string;
  properties?: Record<string, ExtensionConfigurationProperty>;
  [key: string]: unknown;
}

export interface ExtensionContributesLike {
  configuration?: ExtensionConfigurationSchema | ExtensionConfigurationSchema[] | null;
  [key: string]: unknown;
}

export interface ExtensionSettingsSource {
  id: string;
  name: string;
  version?: string;
  description?: string;
  enabled?: boolean;
  active?: boolean;
  contributes?: ExtensionContributesLike | null;
}

export interface ExtensionSettingEntry {
  key: string;
  property: ExtensionConfigurationProperty;
  label: string;
  description?: string;
  defaultValue: unknown;
}

export interface ExtensionSettingsSection {
  id: string;
  title: string;
  extensionName: string;
  version?: string;
  description?: string;
  enabled: boolean;
  active: boolean;
  entries: ExtensionSettingEntry[];
}

export type ExtensionSettingControl =
  | 'boolean'
  | 'enum'
  | 'number'
  | 'string'
  | 'string-array'
  | 'json';

export interface ExtensionSettingEnumOption {
  value: unknown;
  label: string;
  description?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function propertyTypes(property: ExtensionConfigurationProperty): string[] {
  if (typeof property.type === 'string') return [property.type];
  if (Array.isArray(property.type)) {
    return property.type.filter((entry): entry is string => typeof entry === 'string');
  }
  return [];
}

function inferControlFromValue(value: unknown): ExtensionSettingControl {
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return 'string';
  if (Array.isArray(value)) {
    return value.every((entry) => typeof entry === 'string') ? 'string-array' : 'json';
  }
  if (isRecord(value)) return 'json';
  return 'json';
}

export function extensionSettingControl(
  property: ExtensionConfigurationProperty
): ExtensionSettingControl {
  if (Array.isArray(property.enum) && property.enum.length > 0) return 'enum';
  const types = propertyTypes(property);
  if (types.includes('boolean')) return 'boolean';
  if (types.includes('string')) return 'string';
  if (types.includes('number') || types.includes('integer')) return 'number';
  if (types.includes('array')) {
    const itemType = isRecord(property.items) ? property.items.type : undefined;
    return itemType === undefined || itemType === 'string' ? 'string-array' : 'json';
  }
  if (types.includes('object')) return 'json';
  if (types.length === 0) return inferControlFromValue(property.default);
  return 'json';
}

export function extensionSettingEnumOptions(
  property: ExtensionConfigurationProperty
): ExtensionSettingEnumOption[] {
  const values = Array.isArray(property.enum) ? property.enum : [];
  const descriptions = Array.isArray(property.enumDescriptions)
    ? property.enumDescriptions
    : [];
  return values.map((entry, index) => {
    if (isRecord(entry) && Object.prototype.hasOwnProperty.call(entry, 'value')) {
      const label =
        typeof entry.label === 'string' && entry.label.trim()
          ? entry.label
          : String(entry.value);
      const description =
        descriptions[index] ??
        (typeof entry.description === 'string' ? entry.description : undefined);
      return { value: entry.value, label, description };
    }
    return {
      value: entry,
      label: String(entry),
      description: descriptions[index],
    };
  });
}

export function extensionSettingLabel(key: string): string {
  const last = key.split('.').filter(Boolean).pop() ?? key;
  const spaced = last
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim();
  return spaced
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function extensionSettingInputId(key: string): string {
  return `extension-setting-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function extensionSettingDescription(
  property: ExtensionConfigurationProperty
): string | undefined {
  if (typeof property.description === 'string' && property.description.trim()) {
    return property.description.trim();
  }
  if (typeof property.markdownDescription === 'string' && property.markdownDescription.trim()) {
    return property.markdownDescription.trim();
  }
  return undefined;
}

function configurationSchemas(
  contributes: ExtensionContributesLike | null | undefined
): ExtensionConfigurationSchema[] {
  const configuration = contributes?.configuration;
  if (!configuration) return [];
  if (Array.isArray(configuration)) return configuration.filter(isRecord);
  if (isRecord(configuration)) return [configuration];
  return [];
}

function titleFromName(name: string): string {
  return name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function buildExtensionSettingsSections(
  extensions: ExtensionSettingsSource[]
): ExtensionSettingsSection[] {
  return extensions.map((extension) => {
    const schemas = configurationSchemas(extension.contributes);
    const properties: Record<string, ExtensionConfigurationProperty> = {};
    for (const schema of schemas) {
      if (!isRecord(schema.properties)) continue;
      for (const [key, property] of Object.entries(schema.properties)) {
        if (isRecord(property)) properties[key] = property;
      }
    }
    const entries = Object.entries(properties)
      .map(([key, property]) => ({
        key,
        property,
        label: extensionSettingLabel(key),
        description: extensionSettingDescription(property),
        defaultValue: property.default,
      }))
      .sort((left, right) => left.key.localeCompare(right.key));
    const configuredTitle = schemas
      .map((schema) => (typeof schema.title === 'string' ? schema.title.trim() : ''))
      .find(Boolean);
    return {
      id: extension.id,
      title: configuredTitle || titleFromName(extension.name || extension.id),
      extensionName: extension.name,
      version: extension.version,
      description: extension.description?.trim() || undefined,
      enabled: Boolean(extension.enabled),
      active: Boolean(extension.active),
      entries,
    };
  });
}

export function getExtensionSettingValue(
  settings: Settings,
  key: string,
  defaultValue: unknown
): unknown {
  const extra = settings.extra;
  if (Object.prototype.hasOwnProperty.call(extra, key) && extra[key] !== undefined) {
    return extra[key];
  }
  return defaultValue;
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((entry, index) => valuesEqual(entry, right[index]))
    );
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every(
        (key) =>
          Object.prototype.hasOwnProperty.call(right, key) &&
          valuesEqual(left[key], right[key])
      )
    );
  }
  return false;
}

export function isExtensionSettingModified(
  settings: Settings,
  key: string,
  defaultValue: unknown
): boolean {
  const extra = settings.extra;
  if (!Object.prototype.hasOwnProperty.call(extra, key)) return false;
  if (extra[key] === undefined) return false;
  return !valuesEqual(extra[key], defaultValue);
}

function collectDefaultLeaves(
  prefix: string,
  value: unknown,
  out: Array<[string, unknown]>
): void {
  if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      collectDefaultLeaves(`${prefix}.${key}`, entry, out);
    }
    return;
  }
  out.push([prefix, value]);
}

export function pruneExtensionDefaultValues(
  settings: Settings,
  sections: ExtensionSettingsSection[]
): boolean {
  let changed = false;
  const defaultLeaves: Array<[string, unknown]> = [];
  for (const section of sections) {
    for (const entry of section.entries) {
      if (Object.prototype.hasOwnProperty.call(settings.extra, entry.key)) {
        if (valuesEqual(settings.extra[entry.key], entry.defaultValue)) {
          delete settings.extra[entry.key];
          changed = true;
        }
      }
      if (isRecord(entry.defaultValue)) {
        collectDefaultLeaves(entry.key, entry.defaultValue, defaultLeaves);
      }
    }
  }
  for (const [key, defaultValue] of defaultLeaves) {
    if (!Object.prototype.hasOwnProperty.call(settings.extra, key)) continue;
    if (valuesEqual(settings.extra[key], defaultValue)) {
      delete settings.extra[key];
      changed = true;
    }
  }
  return changed;
}

export function formatExtensionSettingValue(value: unknown): string {
  if (typeof value === 'string') return value.length > 0 ? value : '""';
  if (value === undefined) return 'undefined';
  return JSON.stringify(value);
}

export function findExtensionSectionForQuery(
  query: string,
  sections: ExtensionSettingsSection[]
): ExtensionSettingsSection | undefined {
  let normalized = query.trim();
  if (!normalized) return undefined;
  const extMatch = /^@ext:(.+)$/i.exec(normalized);
  if (extMatch) normalized = extMatch[1].trim();
  const lower = normalized.toLowerCase();
  const exact = sections.find(
    (section) =>
      section.id.toLowerCase() === lower ||
      section.title.toLowerCase() === lower ||
      section.extensionName.toLowerCase() === lower
  );
  if (exact) return exact;
  if (!extMatch) return undefined;
  return sections.find(
    (section) =>
      section.id.toLowerCase().includes(lower) ||
      section.title.toLowerCase().includes(lower) ||
      section.extensionName.toLowerCase().includes(lower)
  );
}
