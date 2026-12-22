# Telemetry and Network Behavior

MRCode does **not** include a telemetry, analytics, crash-reporting, or usage-tracking pipeline. No such code exists in the desktop app, browser client, crates, or extension host.

There is no `telemetry.telemetryLevel` setting and no crash-report endpoint. The application does not contact any analytics or update service.

## Outbound connections

The only network activity initiated by MRCode itself is:

1. **Extension marketplace** — when the user searches the Extensions gallery or installs an extension from it, the Rust backend contacts the VS Code Marketplace gallery API (`marketplace.visualstudio.com`) and downloads the `.vsix` from the returned `*.gallerycdn.vsassets.io` URL.
2. **Remote backend** — in browser mode, if the user starts `mrcode-server` and connects from the Remote dialog, the browser sends HTTP requests and opens an SSE stream to the configured server URL. No remote connection is attempted until configured.

Additional traffic may come from:

- Installed extensions in the Node.js extension host
- Language servers and debug adapters started by MRCode
- Git operations against user-configured remotes
- OpenCode Agent (`opencode` process and its configured model providers) when Agent is started
- `mrcode-server` itself (the same git/agent/extension-related traffic as above)

The desktop Tauri updater is configured inactive with no endpoint. MRCode sends no telemetry at startup or during normal editing.

## Privacy and data handling

- Local browser workspaces stay in the browser (File System Access handles in IndexedDB, metadata in `localStorage`) and are never uploaded automatically.
- Remote workspace operations send only the command arguments (paths, content being saved, search queries, terminal input) to the configured `mrcode-server`.
- The remote server URL and token are stored in browser `localStorage` only to support reconnecting.
- The remote server defaults to binding `127.0.0.1` and supports optional bearer-token authentication (`--token` / `MRCODE_SERVER_TOKEN`).

For the authoritative, source-checked inventory of marketplace requests, proxy behavior, TLS handling, extension sandbox network restrictions, and Git/remote traffic, see [Network and Data Handling](../../documentation/docs/reference/network-and-data.md).

Earlier versions of this page described a planned telemetry pipeline and analytics dashboard that were never implemented; that content has been removed.
