import { describe, expect, it } from 'vitest';
import { csvColumnCount, detectCsvDelimiter, parseDelimitedText } from './csv';

describe('detectCsvDelimiter', () => {
  it('honors .tsv paths and otherwise detects the most frequent delimiter', () => {
    expect(detectCsvDelimiter('a\tb\n1\t2', '/repo/data.tsv')).toBe('\t');
    expect(detectCsvDelimiter('a,b\n1,2')).toBe(',');
    expect(detectCsvDelimiter('a;b\n1;2')).toBe(';');
    expect(detectCsvDelimiter('a\tb\n1\t2')).toBe('\t');
  });

  it('ignores delimiters inside quoted values', () => {
    expect(detectCsvDelimiter('"a,b,c,d";"e"\n1;2')).toBe(';');
  });
});

describe('parseDelimitedText', () => {
  it('parses rows with quoted values, escaped quotes and CRLF', () => {
    const rows = parseDelimitedText('name,note\r\n"Doe, John","said ""hi"""\r\nplain,value\r\n');
    expect(rows).toEqual([
      ['name', 'note'],
      ['Doe, John', 'said "hi"'],
      ['plain', 'value'],
    ]);
    expect(csvColumnCount(rows)).toBe(2);
  });

  it('supports newlines inside quoted cells and TSV input', () => {
    expect(parseDelimitedText('a,b\n"line 1\nline 2",c')).toEqual([
      ['a', 'b'],
      ['line 1\nline 2', 'c'],
    ]);
    expect(parseDelimitedText('a\tb\n1\t2', '\t')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('strips BOM and handles empty input', () => {
    expect(parseDelimitedText('\uFEFFa,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseDelimitedText('')).toEqual([]);
  });
});
