---
title: Telemetry and Privacy
description: MRCode does not include telemetry. This page lists the actual network behavior and privacy model.
---

# Telemetry and Privacy

MRCode does **not** implement telemetry, analytics, crash reporting, or usage tracking. There is no telemetry endpoint, no `telemetry.telemetryLevel` setting, and no background update check. The Tauri updater is configured inactive with no endpoint.

## Network behavior

MRCode's own code makes network connections only when the user triggers them:

| Endpoint | Trigger | Sent data |
|---|---|---|
| `marketplace.visualstudio.com` | Extension gallery search or marketplace install | Search query or extension identifier, paging, API version header |
| `*.gallerycdn.vsassets.io` | Downloading an installed `.vsix` | Plain HTTPS GET for the package |
| User-configured `mrcode-server` URL | Browser Remote dialog connect / remote workspace operations | RPC commands and arguments; SSE stream subscription |
| Git remotes | Explicit commit/push/pull/fetch/branch actions | Whatever Git sends for that operation |
| Model providers used by the OpenCode Agent | Agent sessions started by the user | Whatever OpenCode/providers send |
| Extension / LSP / DAP processes | Installed third-party code | Controlled by those programs |

Proxy handling comes from the default `reqwest` client behavior (system proxy and `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`); MRCode has no separate in-app proxy setting. See [Network and Data Handling](../reference/network-and-data.md) for the full, source-verified inventory.

## Local browser data

- Local browser workspaces use File System Access API handles stored in IndexedDB (`mrcode-browser-db`) and workspace/session metadata in `localStorage`.
- Local files are not uploaded automatically. Only commands targeting a remote workspace or remote-only features are sent to `mrcode-server`.
- Remote connection settings (`mrcode-remote-url`, `mrcode-remote-token`) are stored in `localStorage` for reconnect.

## Remote server security

- `mrcode-server` binds `127.0.0.1` by default.
- Optional authentication: `--token` or `MRCODE_SERVER_TOKEN`; clients send `Authorization: Bearer <token>` or `?token=<token>` for SSE.
- Transport is HTTP/SSE, not TLS; use SSH tunneling or a TLS reverse proxy across untrusted networks.
- The server can access files, run Git, spawn PTYs, and start OpenCode with the privileges of the account running it.

## Data subject requests

Because MRCode collects no telemetry or crash data, there is no analytics data to export or erase. Local settings, extension data, keyrings, and browser storage can be cleared by removing the corresponding app/browser data.

## Previous design notes

Older revisions of this page described an opt-in telemetry pipeline, analytics dashboard, crash reporting, and GDPR controls. Those features were design concepts only and were never implemented in the codebase; they have been removed from this documentation.
