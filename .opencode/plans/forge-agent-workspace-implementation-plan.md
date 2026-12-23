# Forge Agent Workspace — Implementation Plan

## Status
- Branch: `feat/forge-agent-workspace-plan`
- Mode: Implementation in progress (UI phases started; no right-panel move per request)
- Design references:
  - `.opencode/plans/extention-pure-plan.md`
  - `.opencode/plans/forge-agent-panel.html`

## Progress Summary
- [x] Phase 0 — Decisions locked (defaults applied)
- [x] Phase 1 — Shell + tokens + tab skeleton
- [x] Phase 2 — Chat tab (real data wiring, Forge layout)
- [x] Phase 3 — Plan tab (derived from real session/tool activity)
- [x] Phase 4 — Changes tab (derived change set + permission accept/reject wiring)
- [x] Phase 5 — Context tab (real available context + local persisted toggles)
- [~] Phase 6 — Layout/navigation integration (commands/palette wiring done; right-panel move intentionally skipped)
- [ ] Phase 7 — Runtime capabilities (live edit/conflict/checkpoint/token-budget API)

## 1) Scope

Reshape the existing built-in Agent experience in mr-code to match the Forge Agent Workspace design (Dark Minimal, Hybrid Workspace, Single Agent, Live Editing direction), without reimplementing native IDE capabilities.

### In scope
- Agent panel UI/UX redesign (Chat / Plan / Changes / Context).
- Information architecture and component refactor for `AgentView`.
- Visual system (theme-aware Forge tokens mapped to mr-code CSS variables).
- Wiring to existing agent/session/message/permission/model/skill data where available.
- Layout/navigation integration for an agent workspace panel.

### Out of scope (for first delivery)
- Rebuilding editor/terminal/explorer/diff/git systems.
- New LLM/runtime protocol unrelated to existing OpenCode bridge.
- Full "live apply + conflict ownership + checkpoint undo" engine (planned as a later runtime phase).

## 2) Current-State Evidence (reviewed)

No VSCode extension manifest (`engines.vscode` / `contributes`) was found. The current implementation is the built-in mr-code Agent feature:

- `src/components/AgentView.tsx` (large monolith): setup/start, session picker, agent/model picker, messages, permissions, forms, inbox, shell/command/attachments, composer.
- `src/components/AgentView.css`: current panel styling.
- `src/components/AgentCenter.tsx` + `AgentCenter.css`: OpenCode Center modal (overview/models/agents/commands/skills/integrations/mcp/plugins/permissions/config).
- `src/stores/agent.ts`: agent state (status, sessions, messages, permissions, forms, inbox, catalogs, streaming).
- `src/lib/agent/controller.ts`, `src/lib/agent/api.ts`, `src/lib/agent/streaming.ts`, `src/lib/agent/permissions.ts`: controller/API/projection helpers.
- Integration points:
  - `src/components/Sidebar.tsx` renders `AgentView` when activity is `agent`.
  - `src/components/AppShell.tsx` opens `AgentCenter` overlay.
  - `src/stores/layout.ts` already supports an `agent` pane type.
  - `src/lib/app-shell/controller.ts` manages shell overlay/layout state.

## 3) Target UX (from design)

- Right-side Agent Workspace (default 360px, resizable, movable/editor-tab capable).
- Header: Forge Agent identity + status, model selector, context budget (`used/limit`) + inspector entry.
- Tabs: `Chat` (default), `Plan`, `Changes`, `Context`.
- Chat: current task, execution summary, assistant/user messages, file change card (+/-), Explain/Review actions, tracked/revertable note.
- Plan: step list (`done/running/pending`), progress, edit plan.
- Changes: aggregated file changes, per-file Open diff / Accept / Revert, Accept all / Revert all.
- Context: token budget, included sources (files/rules/history/skills/etc.), add source, auto-context toggles.
- Composer: attach / @mention / mode, Enter send, Shift+Enter newline, context/model status.
- Visual: Dark Minimal, bg/surface/border/accent aligned with design; prefer VS Code/mr-code theme tokens.

## 4) Gap Summary

| Area | Current | Target | Gap |
|---|---|---|---|
| Placement | Agent in left sidebar activity + optional layout pane | Right workspace panel (default), movable/editor-tab | Layout/shell placement work |
| Structure | Single long chat page | 4 tabs (Chat/Plan/Changes/Context) | Component decomposition + tab state |
| Header | Minimal "AGENT" header | Product header + model + context budget | New header + real/derived context data |
| Chat | Raw tool/message/permission stream | Human summary + change cards + review CTAs | Presentation projection layer |
| Plan | No dedicated plan view | Step tracker | Plan model derivation/UI |
| Changes | Diff only inside permission card | Change review workspace | ChangeSet aggregation + actions |
| Context | Scattered in Center/settings | Context inspector tab | Context snapshot model/UI |
| Styling | Existing panel styles | Forge Dark Minimal | Tokenized restyle, theme-safe |
| Live edit safety | No conflict/ownership model in UI | Live preview/apply/protected/checkpoints | Runtime phase, contract needed |

## 5) Architecture Decisions (proposed)

1. **Keep native systems native:** editor/diff/terminal/git/workspace remain existing mr-code components; Agent Workspace is React-only.
2. **Keep OpenCode bridge as source of truth:** reuse `agentStore` + `lib/agent/controller` + Tauri agent commands/events.
3. **Theme-safe tokens:** add `--agent-*` CSS variables mapped to existing theme vars; Forge palette as default/fallback, not hardcoded override.
4. **No fake actions:** every button maps to a real action or an explicit "not available yet" state.
5. **Incremental refactor:** extract components from `AgentView.tsx` first, then restyle/recompose, preserving behavior.
6. **Derived-first UI:** Plan/Changes/Context start as projections from real session/message/permission/tool data; upgrade to richer runtime contracts later.

## 6) Phased Implementation

### Phase 0 — Lock Decisions ✅
**Goal:** remove ambiguity before code.

Tasks:
- [x] Panel placement: **do not move panel to right for now** (user request). Keep current Agent location; keep dock/editor-tab compatibility for later.
- [x] Branding: `Forge Agent` used in panel UI.
- [x] Theme policy: theme-safe CSS variables (`--forge-*` mapped to existing vars), no hardcoded global override.
- [x] Data truth: Plan/Changes/Context use derived real data from existing store/controller/permissions/messages; unknown values shown safely.

Deliverable:
- [x] Decision notes recorded in this plan.

Acceptance:
- [x] No unresolved blocker for Phase 1-5 UI implementation.

---

### Phase 1 — Shell + Token + Component Skeleton ✅
**Goal:** create the new structure without behavior regression.

Files (actual):
- [x] `src/components/AgentView.tsx` (refactored render/layout)
- [x] `src/components/AgentView.css` (Forge tokens + layout styles)
- [x] `src/components/agent/projections.ts` (new helper/projections)
- [ ] `src/components/agent/AgentHeader.tsx` etc. (not split into separate files yet; structure is in `AgentView.tsx` for low-risk first pass)

Tasks:
- [~] Extracted logic into helper module (`projections.ts`); full component-file split still pending.
- [x] Introduced `--forge-*` / agent token mapping on top of existing theme vars.
- [x] Added tab state (`chat` default) and Forge workspace layout.
- [x] Kept existing actions wired (start/stop/session/model/permissions/forms/send/abort/commands/attachments).

Acceptance:
- [x] Agent panel renders with new skeleton.
- [x] Existing agent flows preserved (TypeScript/build pass).
- [x] No TypeScript regressions in touched frontend files.

---

### Phase 2 — Chat Tab (Primary Experience) ✅
**Goal:** make Chat match the Forge design on real data.

Files (actual):
- [x] `src/components/AgentView.tsx`
- [x] `src/components/AgentView.css`
- [x] `src/components/agent/projections.ts`

Tasks:
- [x] Header: Forge identity, status pill, model picker, context budget indicator, inspector button.
- [x] Current task block: active session title + session actions.
- [x] Execution summary: derived from real tool/message/session activity.
- [x] Message rendering: existing real message/permission/form flow kept inside Chat tab.
- [x] "Explain changes" and "Review diff/Open file" actions added (safe, real actions).
- [x] Tracked/revertable note shown.
- [x] Composer kept functional (attach/mention/commands/shell/send/stop) with Forge styling.

Acceptance:
- [x] Chat tab matches target structure (header/tabs/task/summary/messages/composer).
- [x] Send/stream/abort/permission flows preserved.
- [x] No fake metrics; unavailable values handled safely.

---

### Phase 3 — Plan Tab ✅
**Goal:** provide execution-plan visibility.

Files (actual):
- [x] `src/components/AgentView.tsx`
- [x] `src/components/agent/projections.ts`

Tasks:
- [x] `PlanStep` projection added.
- [x] Steps derived from real timeline signals (tool parts/step parts/compaction/streaming).
- [x] Progress bar/count and step cards rendered.
- [x] "Edit plan" opens composer with a safe prompt template (no fake backend mutation).

Acceptance:
- [x] Plan tab shows stable derived states.
- [x] Empty/fallback state covered.

---

### Phase 4 — Changes Tab ✅
**Goal:** centralize change review.

Files (actual):
- [x] `src/components/AgentView.tsx`
- [x] `src/components/agent/projections.ts`
- [x] `src/lib/agent/permissions.ts` (reused)

Tasks:
- [x] Change projection built from pending permissions + edit/tool patch parts.
- [x] Totals (+/-, files changed) shown.
- [x] Per-file actions:
  - [x] Open file (opens in editor; permission items jump to Chat where permission diff card exists)
  - [x] Accept file / Reject file for real pending permission items
  - [x] Accept all / Reject all wired to real permission responses
- [x] Dirty-buffer conflict warning remains in permission cards.
- [ ] Rich side-by-side diff per selected historical change-set (needs deeper diff contract/history model).

Acceptance:
- [x] Pending/recorded changes visible in one place.
- [x] No fake destructive revert action.

---

### Phase 5 — Context Tab ✅
**Goal:** make context visible and controllable.

Files (actual):
- [x] `src/components/AgentView.tsx`
- [x] `src/components/AgentView.css`

Tasks:
- [x] Context budget card added (estimated from available session/model/message token data; explicit note shown).
- [x] Included sources list shows real available items: active session, open editor tabs, attached files, skills, pending permissions/forms.
- [x] Add source action wired (file picker / attach flow).
- [x] Auto-context toggles added and persisted in `localStorage`.
- [ ] Backend/runtime wiring for toggle effects + exact token accounting (needs OpenCode/runtime contract).

Acceptance:
- [x] Context tab is truthful and useful.
- [x] Toggles persist and do not break prompt flow.

---

### Phase 6 — App Layout / Navigation Integration (Partial) 🟡
**Goal:** place Agent as workspace panel, not just a sidebar utility.

Files (actual):
- [x] `src/components/AgentView.tsx` (tab event listener)
- [x] `src/lib/command-dispatcher.ts` (tab commands)
- [x] `src/lib/browser/builtins.ts` (Command Palette entries)
- [ ] `src/components/Sidebar.tsx` / `AppShell.tsx` / layout right-dock changes (intentionally skipped for now)

Tasks:
- [ ] Move Agent panel to right side by default (**explicitly skipped by user request**).
- [x] Kept existing location (sidebar) and existing layout behavior stable.
- [x] Added commands/actions: `mrcode.agent.chat`, `mrcode.agent.planTab`, `mrcode.agent.changes`, `mrcode.agent.context`.
- [x] OpenCode Center link retained.
- [ ] Register default keybindings in keybinding system (commands are ready; shortcuts not hardcoded to avoid conflicts).
- [ ] "Ask about selection" wiring.

Acceptance:
- [x] Agent tab navigation is accessible from Command Palette/dispatcher.
- [x] Existing sidebar/editor layout behavior remains stable.

---

### Phase 7 — Runtime Capabilities (Live Editing / Safety) ⬜
**Goal:** deliver the advanced behavior promised by design, safely.

Status:
- [ ] Not started (requires backend/runtime contract work).

Scope:
- [ ] Live preview/apply change stream.
- [ ] Protected changes (conflict detection vs user edits).
- [ ] Checkpoint/change ownership for independent undo.
- [ ] Audit/history integration.
- [ ] Real context/token budget from runtime API.

Likely touch points:
- `src-tauri/src/agent/*` and `src-tauri/src/commands/agent_ops.rs`
- `src/lib/agent/*` contracts/events
- editor store / Monaco integration

Acceptance:
- [ ] Agent edits can be previewed/applied without clobbering active user edits.
- [ ] Undo/accept/revert semantics are explicit and test-covered.

## 7) Risks and Mitigations

- **Monolith refactor risk (`AgentView.tsx`)**: do extract-first, behavior-preserving commits; keep old flow behind small adapters.
- **Fake UX risk (plan/context/changes numbers)**: show derived/unknown states; never hardcode demo values in production UI.
- **Theme regression**: use CSS variables and test dark/light.
- **Layout regression**: keep existing sidebar activity and pane mode until right-panel flow is verified.
- **Runtime overpromise**: ship UI phases separately from live-edit/conflict engine.

## 8) Verification Checklist (when implementation starts)

Frontend:
- `npx tsc --noEmit`
- `npm run check` (if applicable in current scripts)
- `npm run lint`
- `npm run build`

Rust (only if Rust touched):
- `cd src-tauri && cargo check`

Extension host (only if touched):
- `cd extension-host && npx tsc --noEmit`

Manual UI smoke:
- Agent start/stop/retry.
- Session create/search/switch/rename/archive/delete.
- Model/agent selection.
- Prompt send/stream/abort.
- Permission approve/reject and diff open.
- Attachment/mention/command flows.
- Tab switching (Chat/Plan/Changes/Context) and responsive resizing.

## 9) Suggested Execution Order

1. Phase 0 decisions
2. Phase 1 skeleton/refactor
3. Phase 2 Chat
4. Phase 4 Changes (high user value)
5. Phase 5 Context
6. Phase 3 Plan
7. Phase 6 layout integration polish
8. Phase 7 runtime/live-edit safety


## 10) Progress Log

- 2026-04-10: Created branch `feat/forge-agent-workspace-plan`.
- 2026-04-10: Added initial implementation plan.
- 2026-04-10: Phase 1/2/3/4/5 UI implemented in `AgentView` (Forge header/tabs/chat/plan/changes/context) with derived real data.
- 2026-04-10: Added `src/components/agent/projections.ts` for plan/change projections.
- 2026-04-10: Added command dispatcher + command palette entries for agent tabs; added `mrcode://agent-tab` event wiring.
- 2026-04-10: Context auto-context toggles persisted locally; open editor tab count surfaced.
- 2026-04-10: Verification passed: `npx tsc --noEmit`, `npm run build`.
- 2026-12-23: Visually ported `.opencode/plans/forge-agent-panel.html` into scoped `.forge-agent` CSS (no Tailwind dependency added): exact Forge palette, 62px header, model/status row, tabs, panel cards, message avatars/bubbles, plan/changes/context panels, and mockup composer layout. Preserved session bar and all existing agent actions; secondary header actions moved into More options menu.
- 2026-12-23: Fixed zero/incorrect agent statistics by wiring them to real runtime data: context window now reads top-level `message.tokens`/`info.tokens` from the latest assistant message against the active model's `limit.context`; Plan/execution summary read the latest `todowrite` todo snapshot; Changes read tool `state.metadata.files` (plus write/edit fallbacks), dedupe unique files, and compute real `+/-` totals and file counts; added projection tests.
- 2026-12-23: Collapsed background agent activity (thinking, tool calls, shell/meta events) into single default-closed accordions per run segment, summarizing as `Ran N commands` / `Ran N actions` / `Thinking` / `Agent is working…`; removed per-step copy/fork actions from background messages.
- 2026-12-23: Removed the duplicate Current task header from chat, made the session selector span the full bar width with wrapping titles, and turned Execution summary into a compact default-closed button with a step counter that expands to show progress and all steps.
- 2026-12-23: Removed the bulky model/ready/context status row; moved the model picker into the header (replacing the Forge Agent branding), reduced readiness to a textless status light, and moved the context counter next to the agent-mode picker in the composer (also shown in the Context tab). Reviewed Plan tab: backed by real todowrite snapshots and kept as the full-detail plan view.
- 2026-12-23: Separated composer actions (paperclip attaches files from disk, @ opens inline mentions, / opens inline commands), removed duplicate top hint buttons/menus, and added OpenCode-style inline typing triggers in the composer for `/` commands and `@` file/skill/agent mentions with keyboard navigation and slash-command sending support.
- 2026-12-23: Removed the header bar entirely, moved the model picker with a reasoning-effort/variant selector and the agent-mode picker to the left side of the composer top row, kept the ready light and context counter on the right, deleted the Workspace context meta row below the composer, and moved New task / Sessions / More options to the right side of the workspace tabs row.
- 2026-12-23: Removed the tracked-changes note, moved model/effort selectors to a footer row below the composer (left) with the agent picker on the right of that row, moved the Compact button next to the context counter in the composer top row, and moved the connection status light into the session bar beside the Fork button.
- 2026-12-23: Matched the agent picker button style to the effort button, stretched the model picker to fill the remaining footer width, and added outside-click dismissal for all composer/header comboboxes and inline composer suggestions.
- 2026-12-23: Implemented revert UX: reverting a user message or staging revert on an assistant reply clears that exchange from the displayed chat (and filters server messages against the staged revert boundary), cancels pending queued messages, aborts an active run, and restores the last user prompt into the focused composer with the caret at the end, editable and ready to send.
- 2026-12-23: Added ArrowUp composer recall of the last user prompt written in the session (with fallback to the latest user message in the transcript), focusing the composer and placing the caret at the end.
- 2026-12-23: Completed message queueing: prompts/commands sent while the agent is streaming now use OpenCode `delivery: "queue"`, the composer keeps a queue/send action beside Stop, inbox items render with delivery labels and cancel buttons, and controller handles `session.inbox.*` events plus inbox refreshes on enqueue/delivery/finish.
- 2026-12-23: Made expanded agent activity accordion headers sticky inside the chat scroll area with opaque themed backgrounds and hover/active states so they can be collapsed without scrolling to the top.
- 2026-12-23: Reworked OpenCode Center settings: Skills, MCP, and Plugins tabs now present friendly rows with status badges and enable/disable switches (backed by comment-preserving `policies` edits in OpenCode JSONC config), built-in plugins are collapsed read-only, and raw JSON dumps are replaced with readable details including MCP resources. Added editable Config source editor with Save/Discard/Reload from disk backed by new Rust `agent_get_config_source`/`agent_save_config_source` commands (JSONC validation, atomic write, reload). Added `src/lib/agent/jsonc.ts` helpers and tests.
- 2026-12-23: Made the Forge prompt box height resizable by dragging the composer top edge grip (pointer capture with pointer events, keyboard ArrowUp/ArrowDown/Home support, persisted in localStorage), and made change review cards fully clickable/keyboard accessible with hover/focus states. `Open diff` now resolves workspace paths from the real patch/diff metadata (plus synthesized edit patches when metadata is missing), loads the actual file content and language into the editor without clobbering dirty buffers, and opens the Monaco diff viewer with the real original/modified sides. Added projection tests for patch preservation/synthesis.
- Pending: Phase 6 right-panel move (skipped by request), keybinding defaults, Phase 7 remaining runtime contracts (live edit/conflict/checkpoint APIs).
