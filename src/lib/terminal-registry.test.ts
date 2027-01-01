import { afterEach, describe, expect, it } from 'vitest';
import {
  clearTerminalRegistry,
  getTerminalContent,
  listTerminals,
  registerTerminal,
  setActiveTerminalId,
  updateTerminalName,
} from './terminal-registry';

function registerFake(id: string, lines: string[], selection = '') {
  return registerTerminal({
    id,
    name: id,
    getBufferLines: (maxLines) => {
      const start = Math.max(0, lines.length - maxLines);
      return {
        lines: lines.slice(start),
        totalLines: lines.length,
        truncated: start > 0,
      };
    },
    getSelection: () => selection,
    getSize: () => ({ cols: 80, rows: 24 }),
  });
}

describe('terminal registry', () => {
  afterEach(() => {
    clearTerminalRegistry();
  });

  it('reads the active terminal buffer with truncation and selection', () => {
    registerFake('t1', ['line 1', 'line 2', 'line 3', 'line 4'], 'selected line');
    registerFake('t2', ['other terminal']);
    setActiveTerminalId('t1');

    const snapshot = getTerminalContent({ maxLines: 2 });
    expect(snapshot.available).toBe(true);
    expect(snapshot.id).toBe('t1');
    expect(snapshot.active).toBe(true);
    expect(snapshot.content).toBe('line 3\nline 4');
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.totalLines).toBe(4);
    expect(snapshot.selection).toBe('selected line');
    expect(snapshot.terminals.map((terminal) => terminal.active)).toEqual([true, false]);
  });

  it('reads a requested terminal and omits selection when disabled', () => {
    registerFake('t1', ['one'], 'selection');
    registerFake('t2', ['two', 'three'], 'other');

    const snapshot = getTerminalContent({
      terminalId: 't2',
      includeSelection: false,
    });
    expect(snapshot.id).toBe('t2');
    expect(snapshot.content).toBe('two\nthree');
    expect(snapshot.selection).toBe('');
  });

  it('reports missing terminals and updates names', () => {
    const unregister = registerFake('t1', ['hello']);
    updateTerminalName('t1', 'Build logs');
    expect(listTerminals()).toEqual([{ id: 't1', name: 'Build logs', active: true }]);

    const missing = getTerminalContent({ terminalId: 'missing' });
    expect(missing.available).toBe(false);
    expect(missing.error).toContain('missing');

    unregister();
    expect(getTerminalContent().available).toBe(false);
  });
});
