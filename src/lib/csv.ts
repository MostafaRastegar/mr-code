export function detectCsvDelimiter(text: string, path?: string): string {
  if (path && /\.tsv$/i.test(path)) return '\t';
  const sampleLine = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .find((line) => line.trim().length > 0);
  if (!sampleLine) return ',';
  const counts: Record<string, number> = { ',': 0, '\t': 0, ';': 0 };
  let inQuotes = false;
  for (let i = 0; i < sampleLine.length; i += 1) {
    const char = sampleLine[i];
    if (char === '"') {
      if (inQuotes && sampleLine[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && char in counts) counts[char] += 1;
  }
  let best = ',';
  for (const candidate of ['\t', ';', ',']) {
    if (counts[candidate] > counts[best]) best = candidate;
  }
  return best;
}

export function parseDelimitedText(text: string, delimiter?: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const sep = delimiter ?? detectCsvDelimiter(source);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      inQuotes = true;
    } else if (char === sep) {
      endField();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      endRow();
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    endRow();
  }
  return rows;
}

export function csvColumnCount(rows: string[][]): number {
  let columns = 0;
  for (const row of rows) {
    if (row.length > columns) columns = row.length;
  }
  return columns;
}
