# MRCode Agent

MRCode Agent brings the OpenCode agent experience to MRCode and Visual Studio Code with the same sidebar UI and Agent Center workflow.

## Features

- Activity Bar sidebar with the Agent workspace: sessions, streaming chat, tool calls, permission reviews, diffs, forms, attachments, skills, and model selection.
- `Ask` side-question mode (`/btw`): type `/btw` in the isolated bottom composer to ask quick questions from the current session context, then return to the Chat tab to resume the normal conversation.
- Agent Center panel: overview, models, agents, commands, skills, integrations, MCP, plugins, permissions, and configuration.
- Automatic OpenCode discovery across `PATH`, nvm, `~/.opencode/bin`, `~/.local/bin`, volta, asdf, bun, pnpm, fnm, `/usr/local/bin`, and `/usr/bin`.
- Command Palette commands under **MRCode Agent**.
- Git commit message generation with semantic commit splitting.
- Settings under `mrc-agent.*`.

## Requirements

- Visual Studio Code 1.90+ or MRCode.
- An OpenCode binary (`opencode >= 2.6.0`) available locally, or configure `mrc-agent.binaryPath`.

## Settings

- `mrc-agent.binaryPath`: Optional explicit path to the `opencode` binary.
- `mrc-agent.readPermissionPolicy`: `ask` (default) or `allow` for file-read permissions.
- `mrc-agent.prewarm`: Start OpenCode automatically when a workspace is open (default `true`).

## Commands

- `mrc-agent.openView`: Focus the Agent sidebar.
- `mrc-agent.openCenter`: Open the Agent Center panel.
- `mrc-agent.newSession`: Start a new agent session.
- `mrc-agent.abortRun`: Stop the current run.
- `mrc-agent.startServer` / `mrc-agent.stopServer`: Control the OpenCode server.
- `mrc-agent.refresh`: Refresh sessions.
- `mrc-agent.reloadWindow`: Reload the application window.
- `mrc-agent.generateCommitMessages`: Generate semantic commit messages for current git changes.
