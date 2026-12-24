const globCache = new Map<string, RegExp>();

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function globToSource(glob: string): string {
  let source = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === '*') {
      if (glob[index + 1] === '*') {
        index += 1;
        if (glob[index + 1] === '/') {
          index += 1;
          source += '(?:.*/)?';
        } else {
          source += '.*';
        }
      } else {
        source += '[^/]*';
      }
    } else if (char === '?') {
      source += '[^/]';
    } else if (char === '[') {
      const end = glob.indexOf(']', index + 1);
      if (end === -1) {
        source += '\\[';
      } else {
        let content = glob.slice(index + 1, end);
        if (content.startsWith('!')) content = `^${content.slice(1)}`;
        source += `[${content}]`;
        index = end;
      }
    } else if (char === '{') {
      const end = glob.indexOf('}', index + 1);
      if (end === -1) {
        source += '\\{';
      } else {
        const options = glob
          .slice(index + 1, end)
          .split(',')
          .map((entry) => escapeRegExp(entry));
        source += `(?:${options.join('|')})`;
        index = end;
      }
    } else {
      source += escapeRegExp(char);
    }
  }
  return source;
}

function compileGlob(pattern: string): RegExp {
  let compiled = globCache.get(pattern);
  if (!compiled) {
    compiled = new RegExp(`^${globToSource(pattern)}$`);
    globCache.set(pattern, compiled);
  }
  return compiled;
}

function normalizeGlob(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

export function matchesGlob(relativePath: string, pattern: string): boolean {
  const normalizedPath = normalizeGlob(relativePath);
  const normalizedPattern = normalizeGlob(pattern);
  if (!normalizedPattern) return false;
  if (compileGlob(normalizedPattern).test(normalizedPath)) return true;
  if (!normalizedPattern.includes('/')) {
    return compileGlob(`**/${normalizedPattern}`).test(normalizedPath);
  }
  return false;
}

export function isExcludedByRules(
  relativePath: string,
  rules: Record<string, boolean>
): boolean {
  let excluded = false;
  for (const [rawPattern, enabled] of Object.entries(rules)) {
    if (typeof enabled !== 'boolean') continue;
    let pattern = rawPattern;
    let value = enabled;
    if (pattern.startsWith('!')) {
      pattern = pattern.slice(1);
      value = !value;
    }
    if (!pattern) continue;
    if (matchesGlob(relativePath, pattern)) excluded = value;
  }
  return excluded;
}
