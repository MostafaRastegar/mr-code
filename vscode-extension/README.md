# MRCode Agent for VS Code

MRCode Agent brings the MRCode OpenCode agent experience into Visual Studio Code with the same UI and workflow.

## Features

- **Activity Bar sidebar** with the MRCode Agent view: sessions, streaming chat, tool calls, permissions, forms, file attachments, model/agent selection, and diffs.
- **OpenCode Center** panel with overview, models, agents, commands, skills, integrations, MCP, plugins, permissions, and configuration tabs.
- **Automatic OpenCode discovery** across `PATH`, nvm, `~/.opencode/bin`, `~/.local/bin`, volta, asdf, bun, pnpm, fnm, `/usr/local/bin`, and `/usr/bin`, preferring the highest supported version (`>= 2.6.0`, major 2).
- **Commands** in the Command Palette under `MRCode Agent:`.
- **Status bar indicator** for the OpenCode server state.

## Requirements

- Visual Studio Code 1.90 or newer.
- A supported OpenCode binary (`opencode >= 2.6.0`) installed locally. You can also set `mrcodeAgent.binaryPath` in settings.

## Usage

1. Open a folder or workspace in VS Code.
2. Click the **MRCode Agent** robot icon in the Activity Bar.
3. The extension starts OpenCode for the active workspace automatically.
4. Send prompts, review permissions and diffs, and manage sessions from the panel.

Use `MRCode Agent: Open OpenCode Center` from the Command Palette to open the full OpenCode Center panel.

## Settings

- `mrcodeAgent.binaryPath`: Optional explicit path to the `opencode` binary.
- `mrcodeAgent.readPermissionPolicy`: `ask` (default) or `allow` for file-read permissions.

## Development

```bash
cd vscode-extension
npm install
npm run sync:ui
npm run build
npm test
npm run package
```

Install the resulting VSIX:

```bash
code --install-extension mrcode-agent-0.4.0.vsix
```
