import { describe, expect, it } from 'vitest';
import { detectLanguageFromContent, languageFromPath } from './languages';
import { languageForPath } from './agent/permissions';

describe('languageFromPath', () => {
  it('detects Dockerfile variants', () => {
    expect(languageFromPath('Dockerfile')).toBe('dockerfile');
    expect(languageFromPath('/repo/Dockerfile.dev')).toBe('dockerfile');
    expect(languageFromPath('/repo/service.dockerfile')).toBe('dockerfile');
    expect(languageFromPath('/repo/Containerfile')).toBe('dockerfile');
  });

  it('detects C and C++ extensions consistently', () => {
    expect(languageFromPath('/repo/main.c')).toBe('c');
    expect(languageFromPath('/repo/main.h')).toBe('c');
    expect(languageFromPath('/repo/main.cpp')).toBe('cpp');
    expect(languageFromPath('/repo/main.cc')).toBe('cpp');
    expect(languageFromPath('/repo/main.cxx')).toBe('cpp');
    expect(languageFromPath('/repo/main.hpp')).toBe('cpp');
    expect(languageFromPath('/repo/main.hh')).toBe('cpp');
    expect(languageFromPath('/repo/main.hxx')).toBe('cpp');
  });

  it('detects JS/TS, JSON, YAML, Markdown and Python variants', () => {
    expect(languageFromPath('/repo/app.mjs')).toBe('javascript');
    expect(languageFromPath('/repo/app.cts')).toBe('typescript');
    expect(languageFromPath('/repo/data.jsonc')).toBe('json');
    expect(languageFromPath('/repo/config.yml')).toBe('yaml');
    expect(languageFromPath('/repo/README.markdown')).toBe('markdown');
    expect(languageFromPath('/repo/script.pyw')).toBe('python');
  });

  it('agent permissions uses the shared language mapping', () => {
    expect(languageForPath('/repo/Dockerfile')).toBe('dockerfile');
    expect(languageForPath('/repo/main.h')).toBe('c');
    expect(languageForPath('/repo/main.hpp')).toBe('cpp');
  });
});

describe('detectLanguageFromContent', () => {
  it('detects requested languages from blank/untitled content', () => {
    expect(detectLanguageFromContent('')).toBe('plaintext');
    expect(detectLanguageFromContent('interface A {\n  x: number;\n}')).toBe('typescript');
    expect(detectLanguageFromContent('const a = { b: 1 };')).toBe('javascript');
    expect(detectLanguageFromContent('{\n  "name": "mrcode"\n}')).toBe('json');
    expect(detectLanguageFromContent('name: mrcode\nversion: 1.0')).toBe('yaml');
    expect(detectLanguageFromContent('# Title\n\nSome text')).toBe('markdown');
    expect(detectLanguageFromContent('def main():\n    print("hi")')).toBe('python');
    expect(detectLanguageFromContent('#include <iostream>\nint main() { std::cout << "hi"; }')).toBe('cpp');
    expect(detectLanguageFromContent('#include <stdio.h>\nint main() { return 0; }')).toBe('c');
    expect(detectLanguageFromContent('FROM node:20 AS build\nRUN npm ci')).toBe('dockerfile');
  });
});
