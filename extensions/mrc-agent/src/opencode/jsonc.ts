import { homedir } from 'node:os';
import { join } from 'node:path';
import { errorMessage } from './util';

export function stripJsonc(input: string): string {
  const text = input.replace(/^\uFEFF/, '');
  let noComments = '';
  let index = 0;
  let inString = false;
  let escaped = false;
  while (index < text.length) {
    const char = text[index];
    if (inString) {
      noComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      index += 1;
      continue;
    }
    if (char === '"') {
      inString = true;
      noComments += char;
      index += 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '/') {
      index += 2;
      while (index < text.length && text[index] !== '\n' && text[index] !== '\r') index += 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      index += 2;
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1;
      if (index < text.length) index += 2;
      noComments += ' ';
      continue;
    }
    noComments += char;
    index += 1;
  }

  let result = '';
  inString = false;
  escaped = false;
  for (let cursor = 0; cursor < noComments.length; cursor += 1) {
    const char = noComments[cursor];
    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }
    if (char === ',') {
      let lookahead = cursor + 1;
      while (lookahead < noComments.length && /\s/.test(noComments[lookahead])) lookahead += 1;
      if (noComments[lookahead] === '}' || noComments[lookahead] === ']') {
        continue;
      }
    }
    result += char;
  }
  return result;
}

export function validateJsonc(content: string): void {
  if (!content.trim()) return;
  try {
    JSON.parse(stripJsonc(content));
  } catch (error) {
    throw new Error(`Invalid OpenCode config: ${errorMessage(error)}`);
  }
}

export function defaultConfigPath(): string {
  const configHome = process.env.XDG_CONFIG_HOME;
  if (configHome) return join(configHome, 'opencode', 'opencode.jsonc');
  const home = process.env.HOME || homedir();
  return join(home, '.config', 'opencode', 'opencode.jsonc');
}
