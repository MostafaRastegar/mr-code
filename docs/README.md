# MRCode Documentation

Welcome to the MRCode documentation. This index covers user guides, architecture notes, and contributor references.

## Quick Links

- [Main Project README](../README.md)
- [Documentation Site](https://dmware-net.github.io/mrcode/) — published from [documentation/](../documentation/docs/index.md)
- [MRCode Agent Guide](../documentation/docs/agent/overview.md)

> `docs/` holds repository/developer reference notes. `documentation/` is the MkDocs Material source for the public documentation site.
- [Browser and Remote Backend](architecture/remote-development.md)
- [Changelog](../CHANGELOG.md)

## Getting Started

- **[Installation Guide](getting-started/installation.md)** — desktop and browser prerequisites, build, and remote server setup
- **[Quick Start](getting-started/quick-start.md)** — desktop, browser, and remote backend workflows
- **[Getting Started Guide](getting-started/getting-started.md)** — development setup and project structure
- **[Features Overview](getting-started/features.md)** — current desktop, browser, and remote capabilities

## Architecture Documentation

- **[Architecture Overview](architecture/overview.md)** — desktop, browser, and remote backend design
- **[Browser and Remote Backend](architecture/remote-development.md)** — local browser filesystem, `mrcode-server` RPC/SSE protocol, workspaces, and security
- **[IPC Design](architecture/ipc-design.md)** — Tauri IPC and NNG communication patterns
- **[Extension System](architecture/extension-system.md)** — Node.js runtime and VS Code API compatibility
- **[UI System](architecture/ui-system.md)** — Monaco editor and React component architecture
- **[LSP Integration](architecture/lsp-integration.md)** — Language Server Protocol implementation
- **[Native API](architecture/native-api.md)** — Rust plugin API for native extensions
- **[Telemetry](architecture/telemetry.md)** — design notes and current network/data behavior
- **[VS Code Compatibility](architecture/vscode-compat.md)** — extension compatibility and API parity

## Development Guides

- **[Extension Compatibility Plan](development/extension-compatibility-plan.md)** — long-term plan for VS Code extension compatibility
- **[Implementation Timeline](development/implementation-timeline.md)** — historical planning timeline
- **[Testing Guide](development/testing.md)** — testing strategies and commands
- **[Session Manager Architecture](development/session-manager.md)** — session management implementation
- **[Performance Optimization](development/performance.md)** — performance notes
- **[WASM Optimization](development/wasm-optimization.md)** — WebAssembly optimization techniques

The `docs/development/PHASE*` files are historical milestone records from earlier development phases. They are kept for reference and may describe intermediate states that have since changed.

## Project Planning

- **[Roadmap](roadmap.md)** — current status and future plans
- **[Library Guide](library-guide.md)** — using MRCode crates independently
- **[Full Feature Notes](full-feature.md)** — original agent integration planning notes, partially historical

## Documentation Structure

```
docs/
├── README.md
├── roadmap.md
├── library-guide.md
├── getting-started/
│   ├── installation.md
│   ├── quick-start.md
│   ├── getting-started.md
│   └── features.md
├── architecture/
│   ├── overview.md
│   ├── remote-development.md
│   ├── ipc-design.md
│   ├── extension-system.md
│   ├── ui-system.md
│   ├── lsp-integration.md
│   ├── native-api.md
│   ├── telemetry.md
│   └── vscode-compat.md
└── development/
    ├── extension-compatibility-plan.md
    ├── implementation-timeline.md
    ├── testing.md
    ├── session-manager.md
    ├── performance.md
    └── wasm-optimization.md
```

## Additional Resources

- **GitHub Repository:** [github.com/dmware-net/mrcode](https://github.com/dmware-net/mrcode)
- **Issue Tracker:** [github.com/dmware-net/mrcode/issues](https://github.com/dmware-net/mrcode/issues)
- **Documentation Site Source:** [documentation/](../documentation/docs/index.md)

## Documentation Updates

This documentation is actively maintained. Last major update: December 2026 (browser mode, `mrcode-server`, `mrcode-agent`, and `1.0.0` architecture).

Found an issue or want to improve the docs? Contributions are welcome.
