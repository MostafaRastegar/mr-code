import { describe, expect, it } from 'vitest';
import {
  appendWhenCondition,
  buildConditionExpression,
  filterWhenConditions,
  SYSTEM_WHEN_CONDITIONS,
} from './when-conditions';

describe('filterWhenConditions', () => {
  it('finds conditions by key, description, category and examples', () => {
    expect(filterWhenConditions('editorTextFocus').map((item) => item.key)).toContain(
      'editorTextFocus'
    );
    expect(filterWhenConditions('explorer').map((item) => item.key)).toEqual(
      expect.arrayContaining(['explorerViewletVisible', 'filesExplorerFocus'])
    );
    expect(filterWhenConditions('python').map((item) => item.key)).toContain(
      'activeEditorLangId'
    );
    expect(filterWhenConditions('active editor language').length).toBeGreaterThan(0);
    expect(filterWhenConditions('not-a-real-condition')).toHaveLength(0);
    expect(filterWhenConditions('').length).toBe(SYSTEM_WHEN_CONDITIONS.length);
  });
});

describe('when condition expression building', () => {
  it('builds boolean and string condition tokens', () => {
    const editorTextFocus = SYSTEM_WHEN_CONDITIONS.find(
      (item) => item.key === 'editorTextFocus'
    )!;
    const langId = SYSTEM_WHEN_CONDITIONS.find((item) => item.key === 'activeEditorLangId')!;
    expect(buildConditionExpression(editorTextFocus)).toBe('editorTextFocus');
    expect(buildConditionExpression(langId)).toBe('activeEditorLangId == markdown');
  });

  it('appends conditions with logical operators', () => {
    const editorTextFocus = SYSTEM_WHEN_CONDITIONS.find(
      (item) => item.key === 'editorTextFocus'
    )!;
    const inputFocus = SYSTEM_WHEN_CONDITIONS.find((item) => item.key === 'inputFocus')!;
    expect(appendWhenCondition('', editorTextFocus)).toBe('editorTextFocus');
    expect(appendWhenCondition('activeEditor', editorTextFocus)).toBe(
      'activeEditor && editorTextFocus'
    );
    expect(appendWhenCondition('activeEditor &&', editorTextFocus)).toBe(
      'activeEditor && editorTextFocus'
    );
    expect(appendWhenCondition('!', inputFocus)).toBe('! inputFocus');
  });
});
