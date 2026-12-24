export type FileTone =
  | 'folder'
  | 'code'
  | 'config'
  | 'docs'
  | 'style'
  | 'markup'
  | 'image'
  | 'test'
  | 'default';

const TONES: Record<string, FileTone> = {
  rs: 'code',
  ts: 'code',
  tsx: 'code',
  js: 'code',
  jsx: 'code',
  mjs: 'code',
  cjs: 'code',
  svelte: 'code',
  vue: 'code',
  py: 'code',
  go: 'code',
  c: 'code',
  h: 'code',
  cpp: 'code',
  hpp: 'code',
  java: 'code',
  kt: 'code',
  rb: 'code',
  php: 'code',
  sh: 'code',
  bash: 'code',
  zsh: 'code',
  lua: 'code',
  sql: 'code',
  swift: 'code',
  json: 'config',
  toml: 'config',
  yaml: 'config',
  yml: 'config',
  ini: 'config',
  env: 'config',
  conf: 'config',
  lock: 'config',
  md: 'docs',
  mdx: 'docs',
  txt: 'docs',
  rst: 'docs',
  css: 'style',
  scss: 'style',
  sass: 'style',
  less: 'style',
  styl: 'style',
  html: 'markup',
  htm: 'markup',
  xml: 'markup',
  svg: 'image',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  ico: 'image',
};

export function getFileTone(fileName: string): FileTone {
  const lower = fileName.toLowerCase();
  if (/(^|\.)(test|spec)\./.test(lower) || lower.startsWith('test_')) {
    return 'test';
  }
  const ext = lower.includes('.') ? lower.split('.').pop() ?? '' : '';
  return TONES[ext] ?? 'default';
}
