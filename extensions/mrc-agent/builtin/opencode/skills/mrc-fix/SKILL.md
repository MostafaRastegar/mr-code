---
name: MRC Fix
description: Diagnose and fix type, lint, or runtime errors in selected code or a file, with the smallest correct change and verification
---

# Fix workflow

Use this workflow when asked to fix an error in a selection or file.

1. Read the supplied target location, selection, and diagnostics carefully. If diagnostics are empty, inspect the code and run the nearest relevant type check, lint, or test command yourself.
2. Locate the root cause instead of patching the symptom. Follow references and call sites when the error depends on surrounding types or behavior.
3. Make the smallest correct change that preserves existing conventions and public behavior. Do not hide errors with broad casts, `any`, `@ts-ignore`, or disabled rules unless the project already relies on that pattern and it is truly required.
4. Validate the fix with the nearest relevant check or test (type check, targeted test, lint). Report the command and its result.
5. Summarize the root cause and the files changed. Do not make unrelated edits.
