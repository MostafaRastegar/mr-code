---
title: Agent Center
description: Manage the OpenCode agent from the Agent Center — overview, models, agents, profiles, commands, skills, integrations, MCP, plugins, permissions, and config.
---

# Agent Center

**Agent Center** (titled **OpenCode** in the panel header and opened as **Open Agent Center** from the Command Palette) is a full panel for inspecting and managing the local OpenCode server. It is an overlay dialog with a header showing the server status and version, a close button, and a row of tabs.

## Open Agent Center

- Command Palette → **MRCode Agent: Open Agent Center**
- Agent header **⋯** menu → **OpenCode Center**
- Composer → the **OpenCode Center** button
- `/center` in the composer
- When a section needs a running server, click **Start server** in the empty state

Press ++escape++ or click outside the panel to close it.

<!-- SCREENSHOT: screenshots/agent/agent-center-overview.png -->
!!! screenshot "Agent Center → Overview tab"
    Capture the full Agent Center dialog with the header status (`ready · <version>`), the tab strip, and the Overview summary cards.

---

## Tabs

| Tab | What it shows |
|---|---|
| **Overview** | Server status, version, binary, workspace, counts, and quick actions |
| **Models** | Configured models and providers; browse/search models |
| **Agents** | Available agents (for example Build, Plan) and their settings |
| **Agent Profiles** | Per-agent model and reasoning-effort profiles; enable **Isolate per agent** to keep profiles separate |
| **Commands** | OpenCode commands (prompts and configured commands) |
| **Skills** | Discovered OpenCode skills plus skills disabled by config policy; enable/disable them |
| **Integrations** | Configured integrations and their connection state |
| **MCP** | MCP servers with status (connected, starting, needs auth, failed, disabled) and configuration summary |
| **Plugins** | Installed OpenCode plugins with source (local or package) and status |
| **Permissions** | Global/workspace feature switches, saved workspace permissions, and permission lookup |
| **Config** | Raw OpenCode JSONC configuration with comment-preserving edits |

Several tabs support a **scope toggle** (global vs. workspace) where the underlying OpenCode setting can be scoped.

<!-- SCREENSHOT: screenshots/agent/agent-center-models.png -->
!!! screenshot "Agent Center → Models tab"
    Capture the Models tab with the provider/model list. If possible, show the scope toggle and an enabled/disabled model switch.

<!-- SCREENSHOT: screenshots/agent/agent-center-skills.png -->
!!! screenshot "Agent Center → Skills tab"
    Capture the Skills tab with skill rows and the enable/disable toggle, including any policy-disabled skill shown from config.

<!-- SCREENSHOT: screenshots/agent/agent-center-mcp.png -->
!!! screenshot "Agent Center → MCP tab"
    Capture the MCP tab with servers showing different status labels (for example connected and failed/needs auth) and their configuration summary.

<!-- SCREENSHOT: screenshots/agent/agent-center-permissions.png -->
!!! screenshot "Agent Center → Permissions tab"
    Capture the Permissions tab showing the global feature switches (Use the browser, Use MCP servers, Enable notifications), saved workspace permissions, and the permission explanation section.

---

## Details per tab

### Overview

Shows whether the OpenCode server is ready, its version and binary path, workspace information, and counts of catalogs (models, agents, skills, MCP servers). Use it as the first stop when diagnosing a connection issue.

### Models

Lists providers and their models. Select a default or browse searchable models. The same models appear in the composer's model picker for a session.

### Agents

Lists the agents exposed by OpenCode (for example Build and Plan) with their description and configuration. Agents are also selectable in the composer with `@agent`.

### Agent Profiles

Lets you pin a **model** and **reasoning effort** per agent instead of sharing one selection. The **Isolate** option stores `mrc-agent.isolateAgentProfiles` and `mrc-agent.agentProfiles` (managed through this tab). Use **Use the agent default model and effort** to clear a profile.

### Commands

Shows commands exposed by OpenCode (prompts and configured commands) that can be invoked from the composer `/` picker.

### Skills

Loads skills from OpenCode (`GET /api/skill`) and combines them with skills disabled by config `policies` (`action: 'skill.use'`). Toggling a skill edits the OpenCode config policies while preserving JSONC comments. `@skill` mentions in the composer attach the skill to the prompt; when the server reports `skill.updated`, the list refreshes automatically.

### Integrations

Lists integrations configured in OpenCode and their state.

### MCP

Shows MCP servers with human-readable status labels and a summary of the target (remote URL or local command). Disabled servers can be toggled according to their config.

### Plugins

Shows installed OpenCode plugins with source summary (**Local** path or **Package** name) and status. If the server is not ready, the tab shows **Start the OpenCode server to manage this section.**

### Permissions

See [Permissions and Auto Approve](permissions.md) for the full explanation of the switches:

- **Use the browser** — allow web fetch and web search tools
- **Use MCP servers** — allow MCP server tools and resources
- **Enable notifications** — host and OS notifications for required approvals and commands running over 30 seconds

It also lists saved workspace permissions and lets you delete entries.

### Config

Displays the OpenCode JSONC configuration source for the selected scope and applies edits without stripping comments.

---

## Next steps

- [Permissions and Auto Approve](permissions.md)
- [Agent Settings](settings.md)
- [Agent sidebar](chat-sidebar.md)
