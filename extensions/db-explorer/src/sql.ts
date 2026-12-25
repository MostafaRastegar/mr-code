const WRITE_KEYWORDS = new Set([
  'insert',
  'update',
  'delete',
  'merge',
  'create',
  'drop',
  'alter',
  'truncate',
  'copy',
  'into',
  'grant',
  'revoke',
  'call',
  'do',
  'vacuum',
  'attach',
  'detach',
  'replace',
  'upsert',
]);

export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let i = 0;
  const length = sql.length;

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed && !isOnlyComments(trimmed)) {
      statements.push(trimmed);
    }
    current = '';
  };

  while (i < length) {
    const ch = sql[i];
    const next = i + 1 < length ? sql[i + 1] : '';

    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i);
      const stop = end < 0 ? length : end + 1;
      current += sql.slice(i, stop);
      i = stop;
      continue;
    }

    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      const stop = end < 0 ? length : end + 2;
      current += sql.slice(i, stop);
      i = stop;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      let j = i + 1;
      current += ch;
      while (j < length) {
        const c = sql[j];
        current += c;
        if (c === '\\' && quote === "'" && j + 1 < length) {
          current += sql[j + 1];
          j += 2;
          continue;
        }
        if (c === quote) {
          if (sql[j + 1] === quote) {
            current += sql[j + 1];
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      i = j;
      continue;
    }

    if (ch === '$') {
      const match = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(i));
      if (match) {
        const tag = match[0];
        const end = sql.indexOf(tag, i + tag.length);
        const stop = end < 0 ? length : end + tag.length;
        current += sql.slice(i, stop);
        i = stop;
        continue;
      }
    }

    if (ch === ';') {
      pushCurrent();
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }
  pushCurrent();
  return statements;
}

export function isOnlyComments(sql: string): boolean {
  return stripSqlNoise(sql).trim().length === 0;
}

export function stripSqlNoise(sql: string): string {
  let result = '';
  let i = 0;
  const length = sql.length;
  while (i < length) {
    const ch = sql[i];
    const next = i + 1 < length ? sql[i + 1] : '';
    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i);
      i = end < 0 ? length : end + 1;
      result += ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end < 0 ? length : end + 2;
      result += ' ';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < length) {
        const c = sql[i];
        if (c === '\\' && quote === "'" && i + 1 < length) {
          i += 2;
          continue;
        }
        if (c === quote) {
          if (sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      result += ' ';
      continue;
    }
    if (ch === '$') {
      const match = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(i));
      if (match) {
        const tag = match[0];
        const end = sql.indexOf(tag, i + tag.length);
        i = end < 0 ? length : end + tag.length;
        result += ' ';
        continue;
      }
    }
    result += ch;
    i += 1;
  }
  return result;
}

function tokenize(sql: string): string[] {
  const cleaned = stripSqlNoise(sql);
  const tokens: string[] = [];
  const regex = /[A-Za-z_][A-Za-z0-9_$]*|[=()]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    tokens.push(match[0].toLowerCase());
  }
  return tokens;
}

export function isReadOnlyStatement(sql: string): boolean {
  const tokens = tokenize(sql);
  if (tokens.length === 0) return true;
  let index = 0;
  while (tokens[index] === '(') index += 1;
  const first = tokens[index];
  if (!first) return true;

  if (first === 'select' || first === 'values' || first === 'table' || first === 'show' || first === 'describe' || first === 'desc') {
    return !tokens.includes('into');
  }
  if (first === 'explain') {
    return !tokens.some((token) => WRITE_KEYWORDS.has(token));
  }
  if (first === 'pragma') {
    return !tokens.includes('=');
  }
  if (first === 'with') {
    return !tokens.some((token) => WRITE_KEYWORDS.has(token));
  }
  return false;
}

export function firstKeyword(sql: string): string {
  const tokens = tokenize(sql);
  let index = 0;
  while (tokens[index] === '(') index += 1;
  return tokens[index] || '';
}

export function describeStatement(sql: string): string {
  const compact = sql.replace(/\s+/g, ' ').trim();
  return compact.length > 80 ? `${compact.slice(0, 77)}...` : compact;
}
