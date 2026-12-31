# MRCode Container Tools

Build, manage, compose, debug, and deploy containerized applications directly from MRCode and Visual Studio Code.

## Features

- **Container Explorer** — an interactive sidebar view listing containers, Compose groups, images, volumes, networks, and registries. Every row is clickable and exposes inline actions plus a detailed action panel (start, stop, restart, pause, remove, logs, terminal, inspect, port links).
- **Container commands** — images, containers, volumes, networks, Compose, registries, prune, and Azure CLI commands are available from the Command Palette under the **Containers** category.
- **Open ports** — click a published port to open it in the integrated browser panel or the external browser (also available from the Command Palette).
- **Docker Compose** — Compose Up, Compose Up - Select Services, Compose Down, Start, Stop, Restart, Logs, and PS, with Compose groups in the explorer showing each service and its status.
- **Dockerfile and Compose editing** — completions, hover documentation, and diagnostics for `Dockerfile` and `compose.yaml` / `docker-compose.yml` files.
- **Generate Docker files** — **Containers: Add Docker Files to Workspace** scaffolds a `Dockerfile` and `.dockerignore`, optionally `compose.yaml`, and debug artifacts for Node.js, Python, and .NET (C#). Templates are provided for C#, Node.js, Python, Ruby, Go, and Java.
- **Registries** — browse and search Docker Hub, inspect tags, pull and push images, log in/out, and delete remote repositories; manage Azure Container Registry repositories and tags via the Azure CLI.
- **Azure integration** — **Containers: Run Azure CLI** starts the Azure CLI in an isolated container, and **Containers: Deploy Image to Azure App Service** updates an App Service container image.
- **Debugging** — generates `launch.json`, `tasks.json`, and `compose.debug.yaml` artifacts for containerized Node.js, Python, and .NET apps.
- **Alternative runtimes** — configure `containers.containerClient` (for example `docker` or `podman`) and `containers.orchestratorClient` (for example `docker compose` or `podman compose`).

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| `containers.containerClient` | `docker` | Container runtime CLI to use. |
| `containers.orchestratorClient` | `docker compose` | Compose CLI to use. |
| `containers.autoRefresh` | `true` | Automatically refresh the explorer while visible. |
| `containers.autoRefreshInterval` | `8000` | Auto refresh interval in milliseconds. |

## Requirements

- Docker (or Podman) and Docker Compose installed and on the `PATH`.
- The integrated terminal for interactive commands such as container shells, Compose operations, and Azure CLI (an external terminal emulator is used only as a fallback when no integrated terminal is available).
- Optional: [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) for Azure Container Registry and App Service features.

## Commands

All commands are in the **Containers** category in the Command Palette:

- Containers: Add Docker Files to Workspace, Refresh Explorer, Prune System, Prune Containers, Prune Images, Prune Volumes, Prune Networks, Run Container, Start/Stop/Restart/Remove/Inspect Container, View Container Logs, Open Terminal in Container, Open Port in External/Integrated Browser
- Images: Pull, Push, Remove, Tag, Build, Inspect
- Volumes: Create, Remove, Inspect
- Networks: Create, Remove, Inspect
- Compose: Up, Up - Select Services, Down, Start, Stop, Restart, Logs, PS
- Registries: Registry Login, Registry Logout, Search Docker Hub, Delete Registry Image
- Azure: Run Azure CLI, Deploy Image to Azure App Service

## License

MIT
