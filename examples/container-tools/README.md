# Container Tools for Visual Studio Code

The Container Tools extension makes it easy to build, manage, and deploy containerized applications from Visual Studio Code. It also provides one-click debugging of Node.js, Python, and .NET inside a container.

## Features

- **Build Image** from the open workspace folder (`docker build -t <tag> .`).
- **Run Container** in detached mode with an optional name and port mapping.
- **List Containers** and **List Images** in the **Container Tools** output channel.
- **Stop Container** and **View Container Logs** using quick pick selection.
- **Compose Up** / **Compose Down** using the configured compose command.
- **Debug in Container** adds an attach configuration for Node.js, Python, or .NET to `.vscode/launch.json`.

All commands are available from the Command Palette under **Containers:**. Output is written to the **Container Tools** output channel. The status bar shows whether Docker is ready, stopped (daemon not running), or unavailable, and commands show a clear message when the Docker daemon is not running.

## Settings

- `containerTools.dockerPath`: path to the Docker CLI (default `docker`).
- `containerTools.composeCommand`: command used for Compose (default `docker compose`).

## Requirements

- Docker CLI (`docker`) available on `PATH`, or configured via `containerTools.dockerPath`.

## Development

```bash
npm install
npm run typecheck
npm run build
npm run package
```

This produces `container-tools-1.0.0.vsix`. Install it from **Extensions → Installed → Install from VSIX...**.

## Source

This sample extension lives in `examples/container-tools/` of the MRCode repository and follows the project's extension skill (`.opencode/skills/mrcode-extension/`).
