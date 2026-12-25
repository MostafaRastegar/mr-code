import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import MarkdownPreview, { detectMarkdownDirection } from './MarkdownPreview';

describe('MarkdownPreview', () => {
  it('renders headings, gfm tables and fenced code', () => {
    const html = renderToStaticMarkup(
      <MarkdownPreview
        content={'# Title\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```'}
      />
    );

    expect(html).toContain('dir="ltr"');
    expect(html).toContain('<h1 dir="auto">Title</h1>');
    expect(html).toContain('<table dir="auto">');
    expect(html).toContain('class="language-ts"');
    expect(html).toContain('const x = 1;');
  });

  it('renders gfm task lists', () => {
    const html = renderToStaticMarkup(
      <MarkdownPreview content={'- [x] done\n- [ ] todo'} />
    );

    expect(html).toContain('type="checkbox"');
    expect(html).toContain('checked');
  });

  it('supports rtl content with automatic direction', () => {
    const html = renderToStaticMarkup(
      <MarkdownPreview
        content={'# سلام دنیا\n\nاین یک متن فارسی است.\n\n```js\nconst a = 1;\n```'}
      />
    );

    expect(html).toContain('dir="rtl"');
    expect(html).toContain('<h1 dir="auto">سلام دنیا</h1>');
    expect(html).toContain('<p dir="auto">این یک متن فارسی است.</p>');
    expect(html).toContain('<pre dir="ltr">');
  });

  it('renders rtl tables with logical alignment', () => {
    const html = renderToStaticMarkup(
      <MarkdownPreview
        content={
          '| افزونه | کاربرد |\n| :--- | ---: |\n| **Prettier** | قالب‌بندی کد |'
        }
      />
    );

    expect(html).toContain('dir="rtl"');
    expect(html).toContain('<table dir="auto">');
    expect(html).toContain('text-align:start');
    expect(html).toContain('text-align:end');
    expect(html).not.toContain('text-align:left');
    expect(html).not.toContain('text-align:right');
  });
});

describe('detectMarkdownDirection', () => {
  it('uses the first strong character', () => {
    expect(detectMarkdownDirection('123 سلام')).toBe('rtl');
    expect(detectMarkdownDirection('123 Hello سلام')).toBe('ltr');
    expect(detectMarkdownDirection('')).toBe('ltr');
  });
});
