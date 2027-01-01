import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CsvPreview from './CsvPreview';

describe('CsvPreview', () => {
  it('renders a table with header, rows and summary', () => {
    const html = renderToStaticMarkup(
      <CsvPreview path="/repo/data.csv" content={'name,age\n"Smith, John",42\nJane,30'} />
    );
    expect(html).toContain('3 rows × 2 columns');
    expect(html).toContain('<th>name</th>');
    expect(html).toContain('<th>age</th>');
    expect(html).toContain('Smith, John');
    expect(html).toContain('Jane');
    expect(html).toContain('Delimiter: Comma');
  });

  it('detects tab separated files and shows an empty message', () => {
    const tsv = renderToStaticMarkup(<CsvPreview path="/repo/data.tsv" content={'a\tb\n1\t2'} />);
    expect(tsv).toContain('Delimiter: Tab');
    expect(tsv).toContain('<th>a</th>');
    const empty = renderToStaticMarkup(<CsvPreview path="/repo/empty.csv" content="" />);
    expect(empty).toContain('This file has no rows to preview.');
  });
});
