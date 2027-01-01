const EXTENSION_LANGUAGES: Record<string, string> = {
  rs: 'rust',
  js: 'javascript',
  jsx: 'javascriptreact',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescriptreact',
  mts: 'typescript',
  cts: 'typescript',
  py: 'python',
  pyw: 'python',
  go: 'go',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  kt: 'kotlin',
  scala: 'scala',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  json: 'json',
  jsonc: 'json',
  xml: 'xml',
  svg: 'xml',
  csv: 'csv',
  tsv: 'csv',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'less',
  md: 'markdown',
  markdown: 'markdown',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'ini',
  sql: 'sql',
  txt: 'plaintext',
};

export interface ExtensionLanguageContribution {
  id: string;
  extensions?: string[];
  filenames?: string[];
  filenamePatterns?: string[];
  aliases?: string[];
}

const extensionLanguageByExtension = new Map<string, string>();
const extensionLanguageByFilename = new Map<string, string>();
const extensionLanguageLabels = new Map<string, string>();

export function registerExtensionLanguages(languages: ExtensionLanguageContribution[]): void {
  for (const language of languages) {
    if (!language.id) continue;
    const label =
      extensionLanguageLabels.get(language.id) ??
      (language.aliases && language.aliases.length > 0 ? language.aliases[0] : language.id);
    extensionLanguageLabels.set(language.id, label);
    if (!LANGUAGE_LABELS.has(language.id)) {
      LANGUAGE_LABELS.set(language.id, label);
      AVAILABLE_LANGUAGES.push({ id: language.id, label });
    }
    for (const extension of language.extensions ?? []) {
      const normalized = extension.replace(/^\./, '').toLowerCase();
      if (normalized) {
        extensionLanguageByExtension.set(normalized, language.id);
      }
    }
    for (const filename of language.filenames ?? []) {
      extensionLanguageByFilename.set(filename.toLowerCase(), language.id);
    }
  }
}

function isDockerfileName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower === 'dockerfile' ||
    lower === 'containerfile' ||
    lower.startsWith('dockerfile.') ||
    lower.startsWith('containerfile.') ||
    lower.endsWith('.dockerfile')
  );
}

export function languageFromPath(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  if (isDockerfileName(name)) return 'dockerfile';
  const byFilename = extensionLanguageByFilename.get(name.toLowerCase());
  if (byFilename) return byFilename;
  const dot = name.lastIndexOf('.');
  if (dot === -1) return 'plaintext';
  const ext = name.slice(dot + 1).toLowerCase();
  return (
    extensionLanguageByExtension.get(ext) ??
    EXTENSION_LANGUAGES[ext] ??
    'plaintext'
  );
}

export function isMarkdownFile(path: string, language?: string): boolean {
  if (language === 'markdown') return true;
  return /\.(md|markdown)$/i.test(path);
}

export function isHtmlFile(path: string, language?: string): boolean {
  if (language === 'html') return true;
  return /\.(html?|xhtml)$/i.test(path);
}

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  apng: 'image/apng',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

export function imageMimeForPath(path: string): string | null {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf('.');
  if (dot === -1) return null;
  return IMAGE_MIME_BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? null;
}

export function isImageFile(path: string): boolean {
  return imageMimeForPath(path) !== null && !/\.svg$/i.test(path);
}

export function isSvgFile(path: string, language?: string): boolean {
  if (/\.svg$/i.test(path)) return true;
  return language === 'svg';
}

export function isCsvFile(path: string, language?: string): boolean {
  if (language === 'csv') return true;
  return /\.(csv|tsv)$/i.test(path);
}

export interface LanguageOption {
  id: string;
  label: string;
}

export const AVAILABLE_LANGUAGES: LanguageOption[] = [
  { id: 'plaintext', label: 'Plain Text' },
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'csharp', label: 'C#' },
  { id: 'css', label: 'CSS' },
  { id: 'csv', label: 'CSV / TSV' },
  { id: 'dockerfile', label: 'Dockerfile' },
  { id: 'go', label: 'Go' },
  { id: 'html', label: 'HTML' },
  { id: 'ini', label: 'INI / TOML' },
  { id: 'java', label: 'Java' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'javascriptreact', label: 'JavaScript React (JSX)' },
  { id: 'json', label: 'JSON' },
  { id: 'kotlin', label: 'Kotlin' },
  { id: 'less', label: 'Less' },
  { id: 'lua', label: 'Lua' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'php', label: 'PHP' },
  { id: 'python', label: 'Python' },
  { id: 'ruby', label: 'Ruby' },
  { id: 'rust', label: 'Rust' },
  { id: 'scss', label: 'SCSS' },
  { id: 'shell', label: 'Shell Script' },
  { id: 'sql', label: 'SQL' },
  { id: 'swift', label: 'Swift' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'typescriptreact', label: 'TypeScript React (TSX)' },
  { id: 'xml', label: 'XML' },
  { id: 'yaml', label: 'YAML' },
];

const LANGUAGE_LABELS = new Map(AVAILABLE_LANGUAGES.map((item) => [item.id, item.label]));

export function languageDisplayName(language: string): string {
  return (
    LANGUAGE_LABELS.get(language) ??
    extensionLanguageLabels.get(language) ??
    language.charAt(0).toUpperCase() + language.slice(1)
  );
}

function hasJsxSyntax(content: string): boolean {
  const hasOpeningTag = /<[A-Za-z][\w.$:-]*(?:\s[^<>]*?)?\/?>/.test(content);
  if (!hasOpeningTag) return false;
  return /<\/[A-Za-z][\w.$:-]*\s*>|<\/>|\/>/.test(content);
}

export function detectLanguageFromContent(content: string): string | null {
  const trimmed = content.trim();
  if (!trimmed) return 'plaintext';

  if (/^#!.*\bpython/.test(trimmed)) return 'python';
  if (/^#!.*\b(node|deno|bun)\b/.test(trimmed)) return 'javascript';
  if (/^#!.*\b(bash|sh|zsh)\b/.test(trimmed)) return 'shell';
  if (/^#\s*syntax\s*=\s*docker\/dockerfile/i.test(trimmed)) return 'dockerfile';

  const lines = trimmed.split(/\r?\n/).filter((line) => line.trim().length > 0);

  const dockerPattern =
    /^\s*(FROM|RUN|CMD|LABEL|MAINTAINER|EXPOSE|ENV|ADD|COPY|ENTRYPOINT|VOLUME|USER|WORKDIR|ARG|ONBUILD|STOPSIGNAL|HEALTHCHECK|SHELL)\b/i;
  const dockerLines = lines.filter((line) => dockerPattern.test(line));
  const firstNonComment = lines.find((line) => !line.trim().startsWith('#'));
  if (
    dockerLines.length >= 1 &&
    firstNonComment &&
    /^\s*FROM\s+\S+/i.test(firstNonComment) &&
    /^\s*FROM\s+[^\s]+([:@/]|\s+AS\s+)/i.test(firstNonComment)
  ) {
    return 'dockerfile';
  }
  if (dockerLines.length >= 2) return 'dockerfile';

  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
    }
  }

  let markdownScore = 0;
  if (/^#{1,6}\s+\S/m.test(trimmed)) markdownScore += 2;
  if (/```/m.test(trimmed)) markdownScore += 2;
  if (/^\s*[-*+]\s+\S/m.test(trimmed)) markdownScore += 1;
  if (/\[[^\]]+\]\([^)]+\)/.test(trimmed)) markdownScore += 1;
  if (/^\s*>\s+/m.test(trimmed)) markdownScore += 1;
  if (/^#{1,6}\s+\S/.test(trimmed)) markdownScore += 1;
  if (markdownScore >= 2) return 'markdown';

  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    const yamlLines = lines.filter(
      (line) =>
        /^\s*(?:-\s+)?[A-Za-z0-9_.-]+:\s*(?:.*)$/.test(line) &&
        !/[;{}]/.test(line)
    );
    const hasCodeKeyword = /\b(function|def|class|const|let|var|import|return|SELECT|FROM|WHERE)\b/i.test(
      trimmed
    );
    if (
      yamlLines.length >= Math.max(1, Math.ceil(lines.length * 0.7)) &&
      !hasCodeKeyword &&
      (/^---\s*$/m.test(trimmed) ||
        lines.length > 1 ||
        /^\s*[A-Za-z0-9_.-]+:\s*\S+\s*$/.test(trimmed))
    ) {
      return 'yaml';
    }
  }

  let pythonScore = 0;
  if (/^\s*(def|class)\s+\w+.*:/m.test(trimmed)) pythonScore += 2;
  if (/^\s*(import|from)\s+\w+/m.test(trimmed)) pythonScore += 1;
  if (/^\s*if\s+__name__\s*==/m.test(trimmed)) pythonScore += 2;
  if (/\bprint\s*\(/.test(trimmed)) pythonScore += 1;
  if (/^\s*(elif|except|finally|with)\b.*:/m.test(trimmed)) pythonScore += 1;
  if (pythonScore >= 2) return 'python';

  let cppScore = 0;
  if (/^\s*#include\s*[<"]/m.test(trimmed)) cppScore += 2;
  if (/\bint\s+main\s*\(/.test(trimmed)) cppScore += 2;
  if (/\bstd::/.test(trimmed)) cppScore += 2;
  if (/#include\s*<(iostream|vector|string|memory|map|set|algorithm|utility)>/.test(trimmed)) {
    cppScore += 2;
  }
  if (/\b(cout|cin|cerr|endl)\b/.test(trimmed)) cppScore += 2;
  if (/\b(namespace|template)\b/.test(trimmed)) cppScore += 1;
  if (cppScore >= 2) {
    if (
      /\bstd::|\b(cout|cin|cerr|endl)\b|#include\s*<(iostream|vector|string|memory|map|set|algorithm|utility)>|\bnamespace\b|\btemplate\b/.test(
        trimmed
      )
    ) {
      return 'cpp';
    }
    return 'c';
  }

  let jsScore = 0;
  let tsScore = 0;
  if (/\b(const|let|var)\s+\w+\s*=/.test(trimmed)) jsScore += 2;
  if (/\bfunction\s+\w*\s*\(/.test(trimmed)) jsScore += 1;
  if (/=>/.test(trimmed)) jsScore += 1;
  if (/\bconsole\.log\s*\(/.test(trimmed)) jsScore += 1;
  if (/\b(import|export)\b.*\b(from|default|const|function|class)\b/.test(trimmed)) {
    jsScore += 1;
  }
  if (/\binterface\s+\w+/.test(trimmed)) tsScore += 2;
  if (/\btype\s+\w+\s*=/.test(trimmed)) tsScore += 2;
  if (/\b(enum|implements)\b/.test(trimmed)) tsScore += 1;
  if (/\b(?:const|let|var)\s+\w+\s*:\s*[A-Z][\w.]*/.test(trimmed)) tsScore += 2;
  if (/\)\s*:\s*[A-Z][\w.<>[\]| ]*\s*\{/.test(trimmed)) tsScore += 1;
  if (
    /:\s*(string|number|boolean|any|unknown|void|never|Record<|Array<|Promise<)/.test(
      trimmed
    )
  ) {
    tsScore += 2;
  }
  if (tsScore >= 2) {
    return hasJsxSyntax(trimmed) ? 'typescriptreact' : 'typescript';
  }
  if (jsScore >= 2 || (jsScore >= 1 && tsScore >= 1)) {
    return hasJsxSyntax(trimmed) ? 'javascriptreact' : 'javascript';
  }

  if (
    /^\s*\{[\s\S]*["'][^"']+["']\s*:/.test(trimmed) ||
    /^\s*\[[\s\S]*\]\s*$/.test(trimmed)
  ) {
    return 'json';
  }

  if (/^\s*<(!DOCTYPE|html|\?xml)\b/i.test(trimmed)) return 'html';

  return null;
}
