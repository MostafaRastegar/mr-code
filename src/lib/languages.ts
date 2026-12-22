const EXTENSION_LANGUAGES: Record<string, string> = {
  rs: 'rust',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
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
  const dot = name.lastIndexOf('.');
  if (dot === -1) return 'plaintext';
  const ext = name.slice(dot + 1).toLowerCase();
  return EXTENSION_LANGUAGES[ext] ?? 'plaintext';
}

export function languageDisplayName(language: string): string {
  switch (language) {
    case 'javascript':
      return 'JavaScript';
    case 'typescript':
      return 'TypeScript';
    case 'json':
      return 'JSON';
    case 'yaml':
      return 'YAML';
    case 'markdown':
      return 'Markdown';
    case 'dockerfile':
      return 'Dockerfile';
    case 'python':
      return 'Python';
    case 'c':
      return 'C';
    case 'cpp':
      return 'C++';
    default:
      return language.charAt(0).toUpperCase() + language.slice(1);
  }
}
