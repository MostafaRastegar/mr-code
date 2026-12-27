import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_ACTION_FALLBACK_COMMANDS,
  formatAgentActionComposerPrompt,
  formatDiagnosticLine,
} from '../webview/src/components/agent/helpers';

test('formats a selection action prompt with diagnostics and code block', () => {
  const prompt = formatAgentActionComposerPrompt({
    action: 'fix',
    command: 'mrc-fix',
    skill: 'mrc-fix',
    path: '/workspace/src/app.ts',
    text: 'const value: number = "text";',
    languageId: 'typescript',
    startLine: 4,
    endLine: 4,
    scope: 'selection',
    diagnostics: [
      {
        line: 4,
        column: 7,
        severity: 0,
        source: 'typescript',
        code: 2322,
        message: "Type 'string' is not assignable to type 'number'.",
      },
    ],
  });

  assert.match(prompt, /^\/mrc-fix\n/);
  assert.match(prompt, /Target: `\/workspace\/src\/app\.ts` \(lines 4-4\)/);
  assert.match(prompt, /Diagnostics \(1\):/);
  assert.match(prompt, /- 4:7 error \[typescript\] \(2322\): Type 'string'/);
  assert.match(prompt, /```typescript\nconst value: number = "text";\n```/);
});

test('formats file scope prompt and reports missing diagnostics', () => {
  const prompt = formatAgentActionComposerPrompt({
    action: 'explain',
    command: 'mrc-explain',
    path: '/workspace/src/app.ts',
    scope: 'file',
    diagnostics: [],
  });
  assert.match(prompt, /^\/mrc-explain\n/);
  assert.match(prompt, /Target: `\/workspace\/src\/app\.ts`/);
  assert.match(prompt, /entire target file is attached/);
  assert.match(prompt, /Diagnostics: none reported by the editor/);
  assert.doesNotMatch(prompt, /```/);
});

test('formats diagnostic severities', () => {
  assert.equal(
    formatDiagnosticLine({ line: 1, column: 2, severity: 1, message: 'warning' }),
    '- 1:2 warning: warning'
  );
  assert.equal(
    formatDiagnosticLine({ line: 1, column: 2, severity: 3, message: 'hint' }),
    '- 1:2 hint: hint'
  );
});

test('provides fallback instructions for all builtin action commands', () => {
  for (const action of ['fix', 'explain', 'review', 'refactor', 'debug', 'deep-plan']) {
    assert.equal(typeof AGENT_ACTION_FALLBACK_COMMANDS[`mrc-${action}`], 'string');
  }
});
