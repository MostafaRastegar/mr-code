import { describe, expect, it } from 'vitest';
import { formatDockerfile } from './dockerfile';
import { canFormatLanguage, formatDocumentText } from './index';

const options = { tabSize: 2, insertSpaces: true };

describe('Dockerfile formatter', () => {
  it('normalizes keywords, continuation indentation and blank lines', () => {
    const input = `from    node:20   as build\n\n\nrun npm   ci && \\\n   npm run build\n\ncopy --from=build /app/dist /usr/share/nginx/html\n`;
    const output = formatDockerfile(input);
    expect(output).toBe(
      `FROM node:20   as build\n\nRUN npm   ci && \\\n    npm run build\n\nCOPY --from=build /app/dist /usr/share/nginx/html\n`
    );
  });

  it('preserves comments, heredocs and final newline', () => {
    const input = `# syntax=docker/dockerfile:1\nFROM alpine\nRUN <<EOF\n  echo hello\nEOF\n`;
    expect(formatDockerfile(input)).toBe(
      `# syntax=docker/dockerfile:1\nFROM alpine\nRUN <<EOF\n  echo hello\nEOF\n`
    );
  });
});

describe('built-in formatters', () => {
  it('supports all requested languages', () => {
    for (const language of [
      'javascript',
      'typescript',
      'json',
      'yaml',
      'markdown',
      'c',
      'cpp',
      'python',
      'dockerfile',
    ]) {
      expect(canFormatLanguage(language)).toBe(true);
    }
    expect(canFormatLanguage('rust')).toBe(false);
  });

  it('formats JavaScript with Prettier', async () => {
    const output = await formatDocumentText('const a={b:1}', 'javascript', {}, options);
    expect(output).toBe('const a = { b: 1 };\n');
  });

  it('formats TypeScript with Prettier', async () => {
    const output = await formatDocumentText('interface A{x:number}\nconst a:A={x:1}', 'typescript', {}, options);
    expect(output).toContain('interface A {\n  x: number;\n}');
    expect(output).toContain('const a: A = { x: 1 };');
  });

  it('formats JSON with Prettier', async () => {
    const output = await formatDocumentText('{"a":1,"b":[2,3]}', 'json', {}, options);
    expect(output).toBe('{ "a": 1, "b": [2, 3] }\n');
  });

  it('formats YAML with Prettier', async () => {
    const output = await formatDocumentText('a:   1\nb: [2,3]', 'yaml', {}, options);
    expect(output).toBe('a: 1\nb: [2, 3]\n');
  });

  it('formats Markdown with Prettier', async () => {
    const output = await formatDocumentText('# Title\n\n* item', 'markdown', {}, options);
    expect(output).toBe('# Title\n\n- item\n');
  });

  it('formats Dockerfile through the unified API', async () => {
    const output = await formatDocumentText('from alpine\nrun echo hi\n', 'dockerfile', {}, options);
    expect(output).toBe('FROM alpine\nRUN echo hi\n');
  });
});
