import type { ReactNode } from 'react';

const CODICON_TOKEN = /\$\(([a-zA-Z0-9_-]+)(~[a-zA-Z0-9_-]+)?\)/g;

export function stripCodiconSyntax(text: string): string {
  return text.replace(CODICON_TOKEN, '').replace(/\s+/g, ' ').trim();
}

export default function CodiconText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const pattern = /\$\(([a-zA-Z0-9_-]+)(~[a-zA-Z0-9_-]+)?\)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const iconName = match[1];
    const modifier = match[2] ? ` codicon-modifier-${match[2].slice(1)}` : '';
    parts.push(
      <span
        key={`codicon-${index}`}
        className={`codicon codicon-${iconName}${modifier}`}
        aria-hidden="true"
      />
    );
    index += 1;
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <>{parts}</>;
}
