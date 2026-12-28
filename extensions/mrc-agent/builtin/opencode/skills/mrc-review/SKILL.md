---
name: MRC Review
description: Review selected code or a file for correctness, regressions, security, performance, and missing tests without editing files
---

# Review workflow

Use this workflow when asked to review code.

1. Do not modify files. Inspect the target, relevant callers, tests, and surrounding conventions as needed.
2. Focus on real defects and risks: correctness bugs, regressions, type/contract mismatches, security issues, performance problems, and missing tests.
3. Report findings ordered by severity (critical, high, medium, low). Every finding must include `file:line`, the problematic behavior, and a concrete suggested fix.
4. Avoid style nits unless they affect maintainability or correctness. If no findings remain, say so explicitly and mention any residual risks that were not verified.
