---
name: MRC Debug
description: Investigate a bug systematically, find its root cause, fix it, and verify the fix
---

# Debug workflow

Use this workflow when asked to debug code or a failure.

1. Restate the observed failure and gather evidence from the target, diagnostics, logs, tests, and nearby call sites.
2. Form a small set of concrete hypotheses and check them with targeted reads or commands. Reproduce the issue when practical; add temporary instrumentation only if needed and remove it afterward.
3. Identify the root cause before editing. Fix it with the smallest change that addresses the cause, not just the symptom.
4. Verify with the nearest reproduction, test, type check, or lint command. Report what was verified and any remaining uncertainty.
