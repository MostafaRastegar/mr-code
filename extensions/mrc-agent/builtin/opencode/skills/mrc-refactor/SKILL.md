---
name: MRC Refactor
description: Refactor selected code or a file while preserving behavior and validating with checks or tests
---

# Refactor workflow

Use this workflow when asked to refactor code.

1. Read the target and its callers/tests to understand the current behavior and public contract.
2. Preserve behavior unless the request explicitly asks for a behavior change. Keep the refactor focused and avoid unrelated cleanup.
3. Improve structure, naming, duplication, or boundaries in small, coherent steps that remain consistent with the surrounding codebase.
4. Validate with the nearest type check, lint, or tests. If tests are missing for the behavior you touched, consider adding a focused test when it fits the request.
5. Summarize what changed and why, including the validation commands run.
