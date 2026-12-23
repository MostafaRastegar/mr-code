import { describe, expect, it } from 'vitest';
import { evaluateWhenClause } from './when-clause';
import type { CommandContext } from './command-context';

function makeContext(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    activeEditor: false,
    editorFocus: false,
    editorTextFocus: false,
    editorHasSelection: false,
    editorReadonly: false,
    editorHasImplementationProvider: false,
    explorerViewletFocus: false,
    explorerViewletVisible: true,
    filesExplorerFocus: false,
    explorerResourceIsRoot: false,
    explorerResourceReadonly: false,
    inputFocus: false,
    svgeditorWebviewFocus: false,
    searchViewletFocus: false,
    scmViewletFocus: false,
    sideBarFocus: false,
    ...overrides,
  };
}

describe('evaluateWhenClause', () => {
  it('does not match vim-only enter bindings outside vim', () => {
    const expression =
      'editorTextFocus && !editorHasMultipleSelections && editorLangId == python && !suggestWidgetVisible && vim.active == true && vim.mode =~ /(Insert|Replace|SurroundInputMode)/';
    expect(evaluateWhenClause(expression, makeContext())).toBe(false);
    expect(evaluateWhenClause(expression, makeContext({ editorTextFocus: true }))).toBe(false);
  });

  it('evaluates regex comparisons', () => {
    const expression = 'editorLangId =~ /sql|cql|postgres/';
    expect(
      evaluateWhenClause(expression, makeContext({ activeEditorLangId: 'postgres' }))
    ).toBe(true);
    expect(
      evaluateWhenClause(expression, makeContext({ activeEditorLangId: 'typescript' }))
    ).toBe(false);
    expect(evaluateWhenClause(expression, makeContext())).toBe(false);
  });

  it('rejects expressions it cannot evaluate instead of matching everything', () => {
    expect(evaluateWhenClause('unsupported ~ syntax', makeContext())).toBe(false);
  });
});
