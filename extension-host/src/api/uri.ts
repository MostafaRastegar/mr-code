export interface UriComponents {
  scheme: string;
  authority?: string;
  path?: string;
  query?: string;
  fragment?: string;
}

function decodeUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function encodeUriPath(path: string): string {
  return path
    .split('/')
    .map((segment) => {
      if (!segment) return segment;
      if (segment === '.' || segment === '..') return segment;
      return encodeURIComponent(segment)
        .replace(/%3A/gi, ':')
        .replace(/%40/gi, '@');
    })
    .join('/');
}

function normalizeFileInput(input: string): string {
  let value = input.replace(/\\/g, '/');
  if (/^[A-Za-z]:\//.test(value)) {
    value = `/${value}`;
  }
  if (value.startsWith('//')) {
    const rest = value.slice(2);
    const slash = rest.indexOf('/');
    const authority = slash === -1 ? rest : rest.slice(0, slash);
    const path = slash === -1 ? '/' : rest.slice(slash);
    return `//${authority}${path}`;
  }
  if (!value.startsWith('/')) {
    value = `/${value}`;
  }
  return value.replace(/\/{2,}/g, '/');
}

function computeFsPath(scheme: string, authority: string, path: string): string {
  if (scheme !== 'file') {
    return path;
  }
  if (authority && authority !== 'localhost') {
    if (/^\/[A-Za-z]:\//.test(path)) {
      return `\\\\${authority}${path.replace(/\//g, '\\')}`;
    }
    return `//${authority}${path}`;
  }
  if (/^\/[A-Za-z]:\//.test(path)) {
    return path.slice(1).replace(/\//g, '\\');
  }
  return path;
}

function normalizePath(path: string): string {
  if (!path) return '';
  const segments = path.split('/');
  const result: string[] = [];
  for (const segment of segments) {
    if (segment === '..') {
      if (result.length > 1 && result[result.length - 1] !== '..') {
        result.pop();
      } else if (result[result.length - 1] !== '') {
        result.push(segment);
      }
    } else if (segment === '.' || (segment === '' && result[result.length - 1] === '')) {
      continue;
    } else {
      result.push(segment);
    }
  }
  let joined = result.join('/');
  if (path.startsWith('/') && !joined.startsWith('/')) {
    joined = `/${joined}`;
  }
  if (path.endsWith('/') && !joined.endsWith('/')) {
    joined += '/';
  }
  return joined;
}

export class Uri {
  readonly scheme: string;
  readonly authority: string;
  readonly path: string;
  readonly query: string;
  readonly fragment: string;
  readonly fsPath: string;

  private constructor(
    scheme: string,
    authority: string,
    path: string,
    query: string,
    fragment: string
  ) {
    this.scheme = scheme.toLowerCase();
    if (this.scheme === 'file' && path.startsWith('//')) {
      const rest = path.slice(2);
      const slash = rest.indexOf('/');
      const parsedAuthority = slash === -1 ? rest : rest.slice(0, slash);
      const parsedPath = slash === -1 ? '/' : rest.slice(slash);
      this.authority = authority || parsedAuthority;
      this.path = parsedPath;
    } else {
      this.authority = authority;
      this.path = path;
    }
    this.query = query;
    this.fragment = fragment;
    this.fsPath = computeFsPath(this.scheme, this.authority, this.path);
  }

  static isUri(thing: unknown): thing is Uri {
    if (thing instanceof Uri) return true;
    if (!thing || typeof thing !== 'object') return false;
    const candidate = thing as Partial<Uri> & { $mid?: unknown };
    return (
      candidate.$mid === 1 &&
      typeof candidate.scheme === 'string' &&
      typeof candidate.path === 'string' &&
      typeof candidate.fsPath === 'string'
    );
  }

  static file(path: string): Uri {
    const normalized = normalizeFileInput(path);
    if (normalized.startsWith('//')) {
      const rest = normalized.slice(2);
      const slash = rest.indexOf('/');
      const authority = slash === -1 ? rest : rest.slice(0, slash);
      const uriPath = slash === -1 ? '/' : rest.slice(slash);
      return new Uri('file', authority === 'localhost' ? '' : authority, uriPath, '', '');
    }
    return new Uri('file', '', normalized, '', '');
  }

  static parse(value: string, strict?: boolean): Uri {
    if (typeof value !== 'string') {
      throw new Error('Invalid URI: not a string');
    }
    const match = value.match(/^(([^:/?#]+):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?/);
    if (!match) {
      if (strict) throw new Error(`Invalid URI: ${value}`);
      return new Uri('', '', value, '', '');
    }
    const scheme = match[2] || '';
    const authority = match[4] || '';
    const rawPath = match[5] || '';
    const query = match[7] || '';
    const fragment = match[9] || '';

    if (!scheme && !authority) {
      return Uri.file(rawPath || value);
    }

    const decodedPath =
      scheme === 'file' || scheme === ''
        ? decodeUriComponent(rawPath)
        : decodeUriComponent(rawPath);
    return new Uri(scheme, authority, decodedPath, query, fragment);
  }

  static from(components: UriComponents): Uri {
    if (!components || typeof components.scheme !== 'string') {
      throw new Error('Uri.from requires a scheme');
    }
    let path = components.path || '';
    if (components.scheme.toLowerCase() === 'file') {
      if (path && !path.startsWith('/')) {
        path = `/${path}`;
      }
    }
    return new Uri(
      components.scheme,
      components.authority || '',
      path,
      components.query || '',
      components.fragment || ''
    );
  }

  static joinPath(base: Uri, ...pathSegments: string[]): Uri {
    if (!base) {
      throw new Error('Uri.joinPath requires a base Uri');
    }
    let newPath = base.path || '';
    for (const segment of pathSegments) {
      if (!segment) continue;
      const trimmed = String(segment).replace(/^\/+|\/+$/g, '');
      if (!trimmed) continue;
      newPath = newPath.endsWith('/') ? `${newPath}${trimmed}` : `${newPath}/${trimmed}`;
    }
    newPath = normalizePath(newPath || '/');
    return new Uri(base.scheme, base.authority, newPath, base.query, base.fragment);
  }

  with(change: {
    scheme?: string;
    authority?: string;
    path?: string;
    query?: string;
    fragment?: string;
  }): Uri {
    if (!change || typeof change !== 'object') {
      throw new Error('Uri.with requires a change object');
    }
    let nextScheme = change.scheme !== undefined ? change.scheme : this.scheme;
    let nextAuthority = change.authority !== undefined ? change.authority : this.authority;
    let nextPath = change.path !== undefined ? change.path : this.path;
    if (change.scheme !== undefined && nextScheme.toLowerCase() === 'file') {
      if (!nextPath) nextPath = '/';
      if (!nextPath.startsWith('/')) nextPath = `/${nextPath}`;
    }
    if (change.authority !== undefined && nextScheme.toLowerCase() === 'file') {
      nextAuthority = nextAuthority || '';
    }
    return new Uri(
      nextScheme,
      nextAuthority || '',
      nextPath || '',
      change.query !== undefined ? change.query : this.query,
      change.fragment !== undefined ? change.fragment : this.fragment
    );
  }

  toString(skipEncoding?: boolean): string {
    let result = '';
    if (this.scheme) {
      result += `${this.scheme}:`;
    }
    if (this.authority || this.scheme === 'file') {
      result += '//';
    }
    if (this.authority) {
      result += this.authority;
    }
    if (this.path) {
      result += skipEncoding ? this.path : encodeUriPath(this.path);
    }
    if (this.query) {
      result += `?${this.query}`;
    }
    if (this.fragment) {
      result += `#${skipEncoding ? this.fragment : encodeURI(this.fragment)}`;
    }
    return result;
  }

  toJSON(): Record<string, unknown> {
    return {
      $mid: 1,
      scheme: this.scheme,
      authority: this.authority,
      path: this.path,
      query: this.query,
      fragment: this.fragment,
      fsPath: this.fsPath,
    };
  }
}

export function uriToFsPath(uri: Uri | { fsPath?: string; path?: string } | string): string {
  if (typeof uri === 'string') return uri;
  if (Uri.isUri(uri)) return uri.fsPath;
  return uri.fsPath || uri.path || '';
}
