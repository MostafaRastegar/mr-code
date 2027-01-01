import { describe, expect, it } from 'vitest';
import {
  detectLanguageFromContent,
  imageMimeForPath,
  isCsvFile,
  isImageFile,
  isMarkdownFile,
  isSvgFile,
  languageFromPath,
} from './languages';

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

  it('detects JSX and TSX with dedicated language ids', () => {
    expect(languageFromPath('/repo/App.tsx')).toBe('typescriptreact');
    expect(languageFromPath('/repo/App.jsx')).toBe('javascriptreact');
  });

  it('maps CSV/TSV and SVG files to highlighted languages', () => {
    expect(languageFromPath('/repo/data.csv')).toBe('csv');
    expect(languageFromPath('/repo/data.tsv')).toBe('csv');
    expect(languageFromPath('/repo/icon.svg')).toBe('xml');
  });

});

describe('image and preview file detection', () => {
  it('detects raster images separately from SVG', () => {
    expect(isImageFile('/repo/photo.png')).toBe(true);
    expect(isImageFile('/repo/photo.JPEG')).toBe(true);
    expect(isImageFile('/repo/photo.webp')).toBe(true);
    expect(isImageFile('/repo/icon.svg')).toBe(false);
    expect(isSvgFile('/repo/icon.svg')).toBe(true);
    expect(isSvgFile('/repo/notes.txt')).toBe(false);
  });

  it('maps image extensions to MIME types', () => {
    expect(imageMimeForPath('/repo/photo.png')).toBe('image/png');
    expect(imageMimeForPath('/repo/photo.jpg')).toBe('image/jpeg');
    expect(imageMimeForPath('/repo/photo.gif')).toBe('image/gif');
    expect(imageMimeForPath('/repo/photo.avif')).toBe('image/avif');
    expect(imageMimeForPath('/repo/notes.txt')).toBeNull();
  });

  it('detects CSV and TSV files', () => {
    expect(isCsvFile('/repo/data.csv')).toBe(true);
    expect(isCsvFile('/repo/data.tsv')).toBe(true);
    expect(isCsvFile('untitled:Untitled-1', 'csv')).toBe(true);
    expect(isCsvFile('/repo/data.json')).toBe(false);
  });
});

describe('isMarkdownFile', () => {
  it('detects markdown by language or extension', () => {
    expect(isMarkdownFile('/repo/README.md')).toBe(true);
    expect(isMarkdownFile('/repo/GUIDE.MARKDOWN')).toBe(true);
    expect(isMarkdownFile('untitled:Untitled-1', 'markdown')).toBe(true);
    expect(isMarkdownFile('/repo/main.ts', 'typescript')).toBe(false);
    expect(isMarkdownFile('/repo/notes.txt')).toBe(false);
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

  it('detects JSX and TSX from content', () => {
    expect(
      detectLanguageFromContent('const App: React.FC = () => <div className="app">Hello</div>;')
    ).toBe('typescriptreact');
    expect(
      detectLanguageFromContent('const App = () => <div className="app">Hello</div>;')
    ).toBe('javascriptreact');
  });
});
