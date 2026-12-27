export interface ConfigPolicy {
  action?: string;
  resource?: string;
  effect?: string;
  [key: string]: unknown;
}

export type ConfigFeatureKind = 'mcp' | 'skill' | 'plugin';

function stripJsoncInternal(input: string): { valid: string; noComments: string } {
  const text = input.replace(/^\uFEFF/, ' ');
  const valid: string[] = [];
  const noComments: string[] = [];
  let inString = false;
  let escaped = false;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (inString) {
      valid.push(char);
      noComments.push(char);
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      index += 1;
      continue;
    }
    if (char === '"') {
      inString = true;
      valid.push(char);
      noComments.push(char);
      index += 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '/') {
      valid.push('  ');
      noComments.push('  ');
      index += 2;
      while (index < text.length && text[index] !== '\n' && text[index] !== '\r') {
        valid.push(' ');
        noComments.push(' ');
        index += 1;
      }
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      valid.push('  ');
      noComments.push('  ');
      index += 2;
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) {
        const next = text[index] === '\n' || text[index] === '\r' ? text[index] : ' ';
        valid.push(next);
        noComments.push(next);
        index += 1;
      }
      if (index < text.length) {
        valid.push('  ');
        noComments.push('  ');
        index += 2;
      }
      continue;
    }
    valid.push(char);
    noComments.push(char);
    index += 1;
  }

  const stripped: string[] = [];
  let inStr = false;
  let esc = false;
  for (let cursor = 0; cursor < valid.length; cursor += 1) {
    const char = valid[cursor];
    if (inStr) {
      stripped.push(char);
      if (esc) esc = false;
      else if (char === '\\') esc = true;
      else if (char === '"') inStr = false;
      continue;
    }
    if (char === '"') {
      inStr = true;
      stripped.push(char);
      continue;
    }
    if (char === ',') {
      let lookahead = cursor + 1;
      while (lookahead < valid.length && /\s/.test(valid[lookahead])) lookahead += 1;
      if (valid[lookahead] === '}' || valid[lookahead] === ']') {
        stripped.push(' ');
        continue;
      }
    }
    stripped.push(char);
  }
  return { valid: stripped.join(''), noComments: noComments.join('') };
}

export function stripJsonc(input: string): string {
  return stripJsoncInternal(input).valid;
}

export function parseJsonc<T = unknown>(input: string): T {
  const stripped = stripJsonc(input).trim();
  if (!stripped) return {} as T;
  return JSON.parse(stripped) as T;
}

export function readConfigPolicies(source: string): ConfigPolicy[] {
  try {
    const parsed = parseJsonc<Record<string, unknown>>(source);
    return Array.isArray(parsed?.policies) ? (parsed.policies as ConfigPolicy[]) : [];
  } catch {
    return [];
  }
}

export function isPolicyDenied(
  policies: ConfigPolicy[],
  kind: ConfigFeatureKind,
  resource: string
): boolean {
  const action = `${kind}.use`;
  let denied = false;
  for (const policy of policies) {
    if (!policy || policy.action !== action) continue;
    const target = typeof policy.resource === 'string' ? policy.resource : '';
    if (!target) continue;
    const matches =
      target === '*' ||
      target === resource ||
      (target.includes('*') || target.includes('?')
        ? globMatch(target, resource)
        : false);
    if (matches) denied = policy.effect === 'deny';
  }
  return denied;
}

function globMatch(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  try {
    return new RegExp(`^${escaped}$`).test(value);
  } catch {
    return false;
  }
}

export function deniedResources(
  policies: ConfigPolicy[],
  kind: ConfigFeatureKind
): string[] {
  const action = `${kind}.use`;
  const resources = new Set<string>();
  for (const policy of policies) {
    if (!policy || policy.action !== action || policy.effect !== 'deny') continue;
    if (typeof policy.resource !== 'string') continue;
    if (!policy.resource || policy.resource === '*') continue;
    if (policy.resource.includes('*') || policy.resource.includes('?')) continue;
    resources.add(policy.resource);
  }
  return Array.from(resources);
}

function skipWhitespace(text: string, index: number): number {
  let cursor = index;
  while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
  return cursor;
}

function scanStringEnd(text: string, start: number): number {
  let escaped = false;
  for (let index = start + 1; index < text.length; index += 1) {
    const char = text[index];
    if (escaped) {
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === '"') {
      return index + 1;
    }
  }
  return text.length;
}

function scanValueEnd(text: string, start: number): number {
  const first = text[start];
  if (first === '"') return scanStringEnd(text, start);
  if (first === '{' || first === '[') {
    const stack: string[] = [first];
    let index = start + 1;
    while (index < text.length && stack.length > 0) {
      const char = text[index];
      if (char === '"') {
        index = scanStringEnd(text, index);
        continue;
      }
      if (char === '{' || char === '[') stack.push(char);
      else if (char === '}' || char === ']') stack.pop();
      index += 1;
    }
    return index;
  }
  let index = start;
  while (index < text.length && !/[\s,}\]]/.test(text[index])) index += 1;
  return index;
}

interface PropertySpan {
  key: string;
  keyStart: number;
  valueStart: number;
  valueEnd: number;
}

function topLevelProperties(valid: string): { open: number; close: number; properties: PropertySpan[] } {
  const open = skipWhitespace(valid, 0);
  if (valid[open] !== '{') throw new Error('Config root must be a JSON object');
  const properties: PropertySpan[] = [];
  let index = open + 1;
  let close = valid.length - 1;
  while (index < valid.length) {
    index = skipWhitespace(valid, index);
    const char = valid[index];
    if (char === ',' || char === '}') {
      if (char === '}') close = index;
      index += 1;
      if (char === '}') break;
      continue;
    }
    if (char !== '"') throw new Error('Invalid JSON object key in config');
    const keyStart = index;
    const keyEnd = scanStringEnd(valid, index);
    const key = JSON.parse(valid.slice(keyStart, keyEnd)) as string;
    index = skipWhitespace(valid, keyEnd);
    if (valid[index] !== ':') throw new Error(`Missing value for config key ${key}`);
    index = skipWhitespace(valid, index + 1);
    const valueStart = index;
    const valueEnd = scanValueEnd(valid, valueStart);
    properties.push({ key, keyStart, valueStart, valueEnd });
    index = skipWhitespace(valid, valueEnd);
  }
  return { open, close, properties };
}

function lineIndentAt(source: string, position: number): string {
  const lineStart = source.lastIndexOf('\n', Math.max(0, position - 1)) + 1;
  let cursor = lineStart;
  let indent = '';
  while (cursor < position && (source[cursor] === ' ' || source[cursor] === '\t')) {
    indent += source[cursor];
    cursor += 1;
  }
  return indent || '  ';
}

function formatPolicies(policies: ConfigPolicy[], propertyIndent: string): string {
  const body = JSON.stringify(policies, null, 2);
  const lines = body.split('\n');
  return lines
    .map((line, index) => (index === 0 ? line : `${propertyIndent}${line}`))
    .join('\n');
}

export function writeConfigPolicies(source: string, policies: ConfigPolicy[]): string {
  const parsed = parseJsonc<Record<string, unknown>>(source);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Config root must be a JSON object');
  }
  const { valid, noComments } = stripJsoncInternal(source);
  if (!valid.trim()) {
    const prefix = source.trim() ? `${source.replace(/\s+$/, '')}\n` : '';
    return `${prefix}{\n  "policies": ${formatPolicies(policies, '  ')}\n}\n`;
  }
  const { properties, close } = topLevelProperties(valid);
  const existing = properties.find((property) => property.key === 'policies');
  if (existing) {
    const propertyIndent = lineIndentAt(source, existing.keyStart);
    const replacement = formatPolicies(policies, propertyIndent);
    return source.slice(0, existing.valueStart) + replacement + source.slice(existing.valueEnd);
  }
  const firstProperty = properties[0];
  const propertyIndent = firstProperty
    ? lineIndentAt(source, firstProperty.keyStart)
    : '  ';
  const formatted = formatPolicies(policies, propertyIndent);
  const beforeClose = noComments.slice(0, close).trimEnd();
  const hasTrailingComma = beforeClose.endsWith(',');
  if (properties.length > 0 && !hasTrailingComma) {
    const lastProperty = properties[properties.length - 1];
    const insertion = `,\n${propertyIndent}"policies": ${formatted}\n`;
    return source.slice(0, lastProperty.valueEnd) + insertion + source.slice(lastProperty.valueEnd);
  }
  const insertion =
    `${propertyIndent}"policies": ${formatted}` + (hasTrailingComma ? ',\n' : '\n');
  const prefix = source.slice(0, close);
  if (!prefix.trim()) {
    return `{\n${insertion}}\n`;
  }
  const separator = prefix.endsWith('\n') ? '' : '\n';
  return prefix + separator + insertion + source.slice(close);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function formatTopLevelValue(value: unknown, propertyIndent: string): string {
  const body = JSON.stringify(value, null, 2) ?? 'null';
  const lines = body.split('\n');
  return lines
    .map((line, index) => (index === 0 ? line : `${propertyIndent}${line}`))
    .join('\n');
}

export function setTopLevelConfigValue(
  source: string,
  key: string,
  value: unknown
): string {
  const parsed = parseJsonc<Record<string, unknown>>(source);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Config root must be a JSON object');
  }
  const { valid, noComments } = stripJsoncInternal(source);
  const encodedKey = JSON.stringify(key);
  if (!valid.trim()) {
    const prefix = source.trim() ? `${source.replace(/\s+$/, '')}\n` : '';
    return `${prefix}{\n  ${encodedKey}: ${formatTopLevelValue(value, '  ')}\n}\n`;
  }
  const { properties, close } = topLevelProperties(valid);
  const existing = properties.find((property) => property.key === key);
  if (existing) {
    const propertyIndent = lineIndentAt(source, existing.keyStart);
    const replacement = formatTopLevelValue(value, propertyIndent);
    return source.slice(0, existing.valueStart) + replacement + source.slice(existing.valueEnd);
  }
  const firstProperty = properties[0];
  const propertyIndent = firstProperty ? lineIndentAt(source, firstProperty.keyStart) : '  ';
  const formatted = formatTopLevelValue(value, propertyIndent);
  const beforeClose = noComments.slice(0, close).trimEnd();
  const hasTrailingComma = beforeClose.endsWith(',');
  if (properties.length > 0 && !hasTrailingComma) {
    const lastProperty = properties[properties.length - 1];
    const insertion = `,\n${propertyIndent}${encodedKey}: ${formatted}\n`;
    return source.slice(0, lastProperty.valueEnd) + insertion + source.slice(lastProperty.valueEnd);
  }
  const insertion =
    `${propertyIndent}${encodedKey}: ${formatted}` + (hasTrailingComma ? ',\n' : '\n');
  const prefix = source.slice(0, close);
  if (!prefix.trim()) {
    return `{\n${insertion}}\n`;
  }
  const separator = prefix.endsWith('\n') ? '' : '\n';
  return prefix + separator + insertion + source.slice(close);
}

function isMcpServerEntry(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  return typeof value.type === 'string' || 'url' in value || 'command' in value;
}

export function extractMcpServersFromConfig(
  source: string
): Record<string, Record<string, unknown>> {
  let parsed: Record<string, unknown>;
  try {
    parsed = parseJsonc<Record<string, unknown>>(source);
  } catch {
    return {};
  }
  if (!isRecord(parsed)) return {};
  const mcp = isRecord(parsed.mcp) ? parsed.mcp : {};
  const servers = isRecord(mcp.servers) ? mcp.servers : {};
  const result: Record<string, Record<string, unknown>> = {};
  for (const [name, entry] of Object.entries(servers)) {
    if (isRecord(entry)) result[name] = entry;
  }
  for (const [name, entry] of Object.entries(mcp)) {
    if (name === 'servers' || name === 'timeout') continue;
    if (isMcpServerEntry(entry)) result[name] = entry;
  }
  return result;
}

function normalizeMcpSection(parsed: Record<string, unknown>): Record<string, unknown> {
  const mcp = isRecord(parsed.mcp) ? { ...parsed.mcp } : {};
  const servers = isRecord(mcp.servers) ? { ...mcp.servers } : {};
  for (const [name, entry] of Object.entries(mcp)) {
    if (name === 'servers' || name === 'timeout') continue;
    if (isMcpServerEntry(entry)) {
      servers[name] = entry;
      delete mcp[name];
    }
  }
  mcp.servers = servers;
  return mcp;
}

export function upsertMcpServerInConfig(
  source: string,
  name: string,
  config: Record<string, unknown>
): string {
  const parsed = parseJsonc<Record<string, unknown>>(source);
  if (!isRecord(parsed)) throw new Error('Config root must be a JSON object');
  const mcp = normalizeMcpSection(parsed);
  const servers = isRecord(mcp.servers) ? { ...mcp.servers } : {};
  servers[name] = config;
  mcp.servers = servers;
  return setTopLevelConfigValue(source, 'mcp', mcp);
}

export function setMcpServerDisabledInConfig(
  source: string,
  name: string,
  disabled: boolean
): string {
  const servers = extractMcpServersFromConfig(source);
  const existing = servers[name];
  if (!existing) return source;
  const next = { ...existing };
  if (disabled) next.disabled = true;
  else delete next.disabled;
  return upsertMcpServerInConfig(source, name, next);
}

export function setFeatureEnabledInConfig(
  source: string,
  kind: ConfigFeatureKind,
  resource: string,
  enabled: boolean
): string {
  const parsed = parseJsonc<Record<string, unknown>>(source);
  const policies = Array.isArray(parsed?.policies) ? [...(parsed.policies as ConfigPolicy[])] : [];
  const action = `${kind}.use`;
  const filtered = policies.filter(
    (policy) => !(policy && policy.action === action && policy.resource === resource)
  );
  if (!enabled) {
    filtered.push({ action, resource, effect: 'deny' });
  } else {
    const wildcardDeny = filtered.some(
      (policy) =>
        policy &&
        policy.action === action &&
        policy.effect === 'deny' &&
        typeof policy.resource === 'string' &&
        policy.resource !== resource &&
        (policy.resource === '*' ||
          ((policy.resource.includes('*') || policy.resource.includes('?')) &&
            globMatch(policy.resource, resource)))
    );
    if (wildcardDeny) {
      filtered.push({ action, resource, effect: 'allow' });
    }
  }
  return writeConfigPolicies(source, filtered);
}
