# MRCode Agent — Skill Mapper & Development Guide

This folder contains development skills for future work on `mrc-agent`. They are not shipped in the VSIX; they document how OpenCode skills map into the extension and how to extend the codebase safely.

## Skill files

- `skills/SKILL.md` — entry point skill for agents working on this extension.
- `skills/references/architecture.md` — host/webview module map and data flow.
- `skills/references/development.md` — adding RPC methods, SSE events, UI panels, and build/package steps.
- `skills/references/testing.md` — verification checklist and runtime constraints.
- The same skill is registered in the repository at `.opencode/skills/mrc-agent/` so OpenCode discovers it automatically.

## OpenCode skill mapper

1. OpenCode exposes workspace skills via `GET /api/skill` (see `src/opencode/api/catalog.ts`).
2. The host RPC `agent_list_skills` maps to `AgentManager.listSkills()` and the webview API `agentApi.listSkills()`.
3. The webview `config/controller` exposes `listSkills()`:
   - `AgentView` loads skills when the server becomes ready and offers `@skill` composer mentions.
   - Mentioned skills are attached to the prompt as `skills: [{ id, name }]` in the `extra` payload.
   - `AgentCenter` → **Skills** tab renders skill rows from the API plus denied config policies.
4. Config policy mapping lives in `webview/src/lib/agent/jsonc.ts`:
   - `readConfigPolicies()` reads `policies` from OpenCode JSONC config.
   - `isPolicyDenied(policies, 'skill', resource)` maps `action: 'skill.use'` + deny/allow rules to the UI switch.
   - `deniedResources()` lists disabled resources not returned by the API.
   - `setFeatureEnabledInConfig(source, 'skill', resource, enabled)` edits `policies` while preserving comments.
5. Server updates (`skill.updated`) trigger `scheduleCatalogsRefresh()` in the controller, so the Skills tab and composer refresh without reloading the window.

## Development workflow

```bash
cd extensions/mrc-agent
npm run typecheck
npm test
npm run build
npm run package
```

Install the generated `mrc-agent-1.0.0.vsix` in MRCode/VS Code and reload the window after host changes. See `skills/references/development.md` for architecture details and extension points.
