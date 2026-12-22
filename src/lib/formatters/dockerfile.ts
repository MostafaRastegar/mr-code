const INSTRUCTION_PATTERN = /^([A-Za-z]+)(?:\s+([\s\S]*))?$/;
const HEREDOC_PATTERN = /<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/;

function normalizeLineEndings(source: string): string {
  return source.replace(/\r\n?/g, '\n');
}

export function formatDockerfile(source: string): string {
  const lines = normalizeLineEndings(source).split('\n');
  const output: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const rawLine = lines[index];
    const trimmed = rawLine.trim();

    if (trimmed === '') {
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('');
      }
      index += 1;
      continue;
    }

    if (trimmed.startsWith('#')) {
      output.push(rawLine.trimEnd());
      index += 1;
      continue;
    }

    const logicalLines: string[] = [rawLine];
    while (
      logicalLines[logicalLines.length - 1].trimEnd().endsWith('\\') &&
      index + 1 < lines.length
    ) {
      index += 1;
      logicalLines.push(lines[index]);
    }
    index += 1;

    const firstTrimmed = logicalLines[0].trim();
    const match = firstTrimmed.match(INSTRUCTION_PATTERN);
    if (!match) {
      output.push(firstTrimmed);
      continue;
    }

    const keyword = match[1].toUpperCase();
    const rest = (match[2] ?? '').trim();
    const firstLine = rest ? `${keyword} ${rest}` : keyword;
    output.push(firstLine);

    const heredocMatch = rest.match(HEREDOC_PATTERN);
    if (heredocMatch && !firstTrimmed.endsWith('\\')) {
      const terminator = heredocMatch[1];
      while (index < lines.length) {
        const heredocLine = lines[index];
        output.push(heredocLine);
        index += 1;
        if (heredocLine.trim() === terminator) break;
      }
      continue;
    }

    for (let lineIndex = 1; lineIndex < logicalLines.length; lineIndex += 1) {
      const continuation = logicalLines[lineIndex].trim();
      const hasContinuation = continuation.endsWith('\\') && lineIndex < logicalLines.length - 1;
      const body = hasContinuation ? continuation.slice(0, -1).trimEnd() : continuation;
      output.push(`    ${body}${hasContinuation ? ' \\' : ''}`);
    }
  }

  while (output.length > 0 && output[output.length - 1] === '') {
    output.pop();
  }

  return `${output.join('\n')}\n`;
}
