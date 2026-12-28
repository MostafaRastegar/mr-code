---
title: Network and Data Handling
description: Every outbound connection MRCode makes, what each one sends, and the exact switch that turns it off — plus proxy and corporate CA behaviour.
---

# Network and Data Handling

This page is written for security reviewers: it lists every outbound connection the MRCode application makes on its own, what triggers it, what leaves the machine, and the switch that disables or redirects it. Every row was checked against the source in this repository, not against an earlier document; the file and line references are given so the claims can be re-checked. Anything that could not be confirmed from the code is called out as unverified at the end rather than stated as fact.

In desktop mode MRCode is a Tauri application: a Rust backend plus a system webview. The desktop backend's Extensions Marketplace reads the repository's `extensions/` folder from GitHub; legacy VS Code gallery commands remain in the Rust backend but are not used by the Extensions UI. In browser mode the frontend runs as a static site and can open a connection only to the `mrcode-server` URL the user explicitly configures in the Remote Server dialog. Local browser workspaces use File System Access API/OPFS and make no network requests.

## At a glance

| # | Host / endpoint | Triggered by | What is sent | How to turn it off |
|---|---|---|---|---|
| 1 | `marketplace.visualstudio.com` — `POST /_apis/public/gallery/extensionquery` | A marketplace search in the Extensions view, or installing an extension from the marketplace | The search text, or `<publisher>.<extension>`, plus page number/size and API version in the `Accept` header. No account, token, cookie or device identifier. | No in-app switch. Avoid the marketplace (install a `.vsix` from disk instead) and block the host at your firewall or proxy. |
| 2 | `<publisher>.gallerycdn.vsassets.io` — `GET .../*.vsix` | The same install action, once the API has answered with a download URL | A plain HTTPS GET for the extension package. The request sets a `User-Agent` string that impersonates VS Code (`marketplace/mod.rs:349`). | Same as #1. The hostname is per-publisher, so allow `*.gallerycdn.vsassets.io` or block the extension download path at the proxy. |
| 3 | `<publisher>.gallerycdn.vsassets.io` — icon images | Gallery result rendering | Nothing: the webview is not permitted to load remote images, so no request is made. See [Extension icons](#extension-icons). | Not applicable — already blocked by CSP. |
| 4 | Tauri updater endpoint | — | Nothing. The updater is configured inactive and no endpoint is set. | Already off. See [Updates](#updates). |
| 5 | Any host an **extension** chooses | The extension's own code, running in the Node.js extension host | Whatever the extension sends. MRCode does not proxy, inspect or restrict it on macOS or Windows. | Not possible from inside MRCode on macOS/Windows; block the process at the OS level. See [Extension traffic](#extension-traffic). |
| 6 | Any host a **language server** or **debug adapter** chooses | A server process started by the user's configuration | Whatever that process sends. | Not possible from inside MRCode; configure the server or block it at the OS level. |
| 7 | Git remotes (`github.com`, internal Git servers, …) | An explicit fetch, pull, push or clone in the Git view | Whatever the Git client sends for that operation. | Do not run the operation. No background Git traffic exists. |
| 8 | User-configured `mrcode-server` URL | Browser mode: connecting in the Remote dialog, opening a remote workspace, terminal/Git/Agent/remote file commands | RPC command arguments and SSE subscription; URL/token are stored in browser `localStorage` | Do not configure a remote server, or disconnect in the Remote dialog; `mrcode-server` binds `127.0.0.1` by default |
| 9 | OpenCode/model provider endpoints | Starting the Agent/OpenCode server and running Agent sessions | Requests made by the `opencode` child process and configured providers | Do not start Agent, or configure/disable providers in OpenCode |
| 10 | `api.github.com` — `GET /repos/MostafaRastegar/mr-code/git/trees/main?recursive=1` | App startup (Extension update count badge check), opening the Extensions view (MRCode Marketplace auto-load), clicking **Refresh**, or installing/updating a repository extension | No search text or user data. If `GITHUB_TOKEN` is set, an `Authorization: Bearer` header is sent | No in-app switch; avoid the Extensions marketplace, point `MRCODE_MARKETPLACE_REPO` at another repository, or block the host at the firewall/proxy |
| 11 | `github.com` — `GET /MostafaRastegar/mr-code/tree/main/extensions...` | Fallback directory listing when the GitHub API rate limit is reached (startup badge check or Marketplace load/refresh) | No user data (plain directory page HTML) | Same as #10 |
| 12 | `raw.githubusercontent.com` — `GET /MostafaRastegar/mr-code/main/extensions/...` | Loading `package.json` and icons while listing the MRCode Marketplace (startup check, Marketplace load/refresh); downloading `.vsix` on install/update | No user data (plain HTTPS GET for files; icons are loaded by the webview via `<img>` for the allow-listed host) | Same as #10; avoid installing/updating repository extensions |

Rows 1–2 and 10–12 are the connections that originate in MRCode's own code. Rows 5–7 originate in code MRCode starts but does not control.

## Marketplace requests

The **MRCode Marketplace** source reads the `extensions/` folder of `MostafaRastegar/mr-code` from GitHub. It uses the GitHub tree API (`api.github.com`) when available, falls back to GitHub directory pages (`github.com`), and fetches manifests, icons, and `.vsix` files from `raw.githubusercontent.com`. The repository/branch can be changed with `MRCODE_MARKETPLACE_REPO` / `MRCODE_MARKETPLACE_REF`; an optional `GITHUB_TOKEN` only adds an Authorization header to GitHub API requests. The catalog is cached in `storage_dir/marketplace-repo-cache.json` and is only used as an offline fallback when a refresh fails.

The legacy VS Code gallery client (no longer exposed in the Extensions UI) talks to the public VS Code Marketplace gallery API. There are two copies of that client in the tree — one in the Tauri binary (`src-tauri/src/marketplace/mod.rs`) and one in the session crate (`crates/mrcode-session/src/marketplace.rs`) — and both use the same endpoint constant:

```rust
const MARKETPLACE_API_URL: &str =
    "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery";
```

`src-tauri/src/marketplace/mod.rs:15`, `crates/mrcode-session/src/marketplace.rs:15`

### What triggers it

Search: opening the Extensions view and submitting a query. `src/components/ExtensionGallery.tsx:45` calls the `search_marketplace` Tauri command, which forwards to `marketplace::search_marketplace` (`src-tauri/src/commands/extension_ops.rs:68-70`). The request is a `POST` to the endpoint above with a JSON body containing the search text (`filterType: 10`), the page number and page size (`src-tauri/src/marketplace/mod.rs:111-132`). Nothing is sent at startup: the gallery does not query the marketplace until you search.

Install: `install_from_marketplace` (`src-tauri/src/commands/extension_ops.rs:80`) first repeats the same `extensionquery` call with `filterType: 7` and the `<publisher>.<name>` identifier to obtain the package URL (`get_extension_details`, `src-tauri/src/marketplace/mod.rs:205-229`), then downloads the package (`download_extension`, `src-tauri/src/marketplace/mod.rs:298-352`).

### What leaves the machine

For both calls: the query text or extension identifier, the paging parameters, and the required `Accept: application/json;api-version=3.0-preview.1` header. The client is built as `reqwest::Client::new()` (`src-tauri/src/marketplace/mod.rs:11-12`), which has no cookie store and no authentication; the code sets no `Authorization` header, and no user, machine or installation identifier exists anywhere in the request path. A marketplace search therefore discloses the search terms you typed, and your IP address as with any HTTPS request — nothing else.

The package download is a plain `GET` against the URL the API returned. In testing against the live API, that URL was on a per-publisher CDN host:

```text
Microsoft.VisualStudio.Services.VSIXPackage ->
  https://rust-lang.gallerycdn.vsassets.io/extensions/rust-lang/rust-analyzer/0.4.3155/.../Microsoft.VisualStudio.Services.VSIXPackage
```

The host is not hardcoded in MRCode; it is whatever the gallery returns. Treat `*.gallerycdn.vsassets.io` as the download domain in firewall rules, and note that Microsoft can change it without a MRCode release. That download sets a `User-Agent` header claiming to be VS Code 1.80.0 (`src-tauri/src/marketplace/mod.rs:349`) — a compatibility workaround inherited from VS Code's downloader, and the only spoofed header in the codebase.

### The switch

There is no setting that disables the marketplace. `configuration-options.md` lists `extensions.autoUpdate` and `extensions.autoCheckUpdates`, but neither key is read anywhere in the code, and there is no background update check to suppress — the MRCode Marketplace is contacted on app startup (for the Extension update badge), when you open the Extensions view, click **Refresh**, or install/update an extension; legacy VS Code gallery commands are only contacted if a caller invokes them.

If a reviewer needs MRCode to make no marketplace connections at all, the supported path is:

- **Install extensions from disk.** Install from VSIX (`install_extension`, which calls `session.install_vsix_package`) unzips a local file and never touches the network.
- **Block the hosts** at the firewall or proxy: `marketplace.visualstudio.com`, `*.gallerycdn.vsassets.io`, `api.github.com`, `github.com`, and `raw.githubusercontent.com`, TCP 443. Marketplace searches/refreshes will then fail with the errors MRCode displays; the cached MRCode Marketplace catalog (if present) is shown with a warning and the editor itself is unaffected.

### Extension icons

Gallery results carry an icon URL from the marketplace CDN, and cards render it as `<img src={ext.icon_url}>`. The webview CSP (`src-tauri/tauri.conf.json`) restricts `img-src` to `'self' asset: data: https://asset.localhost https://raw.githubusercontent.com`, so VS Code Marketplace CDN icons are blocked and no request is made to `*.gallerycdn.vsassets.io`, while **MRCode Marketplace** icons from `raw.githubusercontent.com` are allowed and fetched. If the CSP is widened again, update this page.

## Browser remote backend

Browser mode (`npm run dev` / static export) uses the local browser filesystem for `/browser/...` paths and never uploads those files automatically. When the user connects to `mrcode-server` from the Remote Server dialog, the browser:

- calls `GET /health` and `POST /rpc` on the configured URL (with `Authorization: Bearer <token>` if a token is set);
- opens a long-lived `GET /events` SSE stream for terminal and Agent events;
- persists the server URL and token in `localStorage` (`mrcode-remote-url`, `mrcode-remote-token`) for auto-reconnect.

`mrcode-server` itself is a separate process started by the user. It binds `127.0.0.1` by default, supports optional token authentication (`--token` / `MRCODE_SERVER_TOKEN`), and performs filesystem, Git, terminal, and Agent operations on the machine where it runs. Its outgoing connections are determined by those operations (Git remotes, OpenCode/model providers, extensions, etc.).

Desktop Tauri mode does not use `mrcode-server` and never contacts it.

---

## Updates

The updater is configured, not merely unused:

```json
"plugins": {
  "updater": {
    "active": false,
    "dialog": true,
    "endpoints": [],
    "pubkey": ""
  }
}
```

`src-tauri/tauri.conf.json:89-96`

No update endpoint is set, no public key is configured, and the updater plugin is not a dependency of the Rust workspace or of the JS packages. There is no code path in the repository that checks for, downloads or installs an update. MRCode makes zero update-related requests, so there is nothing here to disable.

## Extension traffic

Installed extensions run in a separate Node.js process, the extension host, and they can open sockets with the full Node.js `http`/`https`/`net` APIs. What MRCode does about that depends on the platform.

`SandboxConfig` defaults to `allow_network: false` (`crates/mrcode-extension-host/src/sandbox.rs:34`, `:43`), but `ExtensionHostManager::start` builds the spawn config with `allow_network: true` and `allow_file_write: true` (`crates/mrcode-extension-host/src/manager.rs:263-267`) so standard VS Code extensions can run local servers, download dependencies and write caches/workspace files. On Linux with `bwrap`, the extension host therefore has network access and writable `$HOME` and `/tmp` while the rest of the filesystem is read-only; `--unshare-net` is only added when `allow_network` is false (`crates/mrcode-extension-host/src/sandbox.rs:160-162`).

| Platform | Network restriction on the extension host |
|---|---|
| Linux with `bwrap` available | Not enforced by default: the host is spawned with `allow_network: true` (`sandbox.rs:160-162` adds `--unshare-net` only when false). |
| Linux without `bwrap` | Not enforced — the fallback applies no limits (`sandbox.rs:181-189`). |
| macOS | Not enforced. `apply_macos_sandbox` sets `NODE_ENV` and resource limits and nothing else (`sandbox.rs:192-204`). |
| Windows | Not enforced. The Job Object sets memory and CPU limits (`sandbox.rs:207-223`); it has no network component. |

So an installed extension can contact any host it likes on every platform, and MRCode neither proxies nor logs that traffic. Extensions are third-party code; a data-handling assessment has to treat them as such. To contain them, use per-process firewall rules on the extension host executable (the bundled `bin/node` running `extension-host/dist`), or run MRCode in a network-restricted container.

Language servers and debug adapters are ordinary child processes started from your configuration. MRCode's LSP and DAP crates contain no HTTP client at all (no `reqwest`, `ureq` or `fetch` usage in `crates/mrcode-lsp/` or `crates/mrcode-dap/`), so any traffic they generate is their own — typically update checks or telemetry in the server itself, which is outside MRCode's control.

## Git

Git operations use the `git2` library against the remotes you configured. They run only when you invoke them — `git_fetch` (`src-tauri/src/commands/git_ops.rs:443`) and the fetch/pull/push commands around it. Nothing polls a remote in the background. Firewall rules for Git hosts are therefore only needed if you use Git from MRCode.

## Telemetry

**MRCode sends no telemetry.** There is no telemetry, analytics, crash-report or usage-reporting code in the tree: no source file under `src/`, `src-tauri/src/`, `crates/` or `extension-host/` mentions telemetry other than two VS Code API compatibility shims (`extension-host/src/api/vscode.ts`, `extension-host/src/api/env.ts`, which exist so extensions that call `env.isTelemetryEnabled` do not break).

!!! warning "Discrepancy with other pages"
    [`architecture/telemetry.md`](../architecture/telemetry.md) and the Telemetry Settings table in [`configuration-options.md`](configuration-options.md#telemetry-and-network) describe a telemetry pipeline, a `telemetry.telemetryLevel` setting and a crash-report endpoint. None of that is implemented in this tree: the setting key is not read by the configuration system, and no such endpoint exists. Until those pages are rewritten, treat this page as authoritative for what leaves the machine, and those pages as design intent.

## Proxies

MRCode's own code reads no proxy environment variables directly. Rust HTTP clients (`reqwest`) use their default system/environment proxy behavior, and browser mode `fetch()` follows the browser's proxy configuration. `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` are documented for that behavior; there is no `env::var("HTTP_PROXY")` in any crate.

Proxy behaviour nevertheless exists, because the marketplace client is a default `reqwest` client, and `reqwest` enables system proxies by default. The pinned version is `reqwest 0.11.27` (`Cargo.lock:4496-4497`, declared at `src-tauri/Cargo.toml:76` and `crates/mrcode-session/Cargo.toml:33`), whose documentation states that system proxies are enabled by default and whose proxy module reads:

| Variable | Used for | Notes |
|---|---|---|
| `HTTPS_PROXY` / `https_proxy` | HTTPS requests | Uppercase wins; lowercase is the fallback |
| `HTTP_PROXY` / `http_proxy` | HTTP requests | Ignored when `REQUEST_METHOD` is set (CGI safety) |
| `ALL_PROXY` / `all_proxy` | Both schemes | Lower priority than the scheme-specific variables |
| `NO_PROXY` / `no_proxy` | Hosts that bypass the proxy | Supports domains, CIDR blocks and `*` |

On macOS `reqwest` also reads the system proxy configuration (SystemConfiguration dynamic store) and on Windows the `Internet Settings` registry values, so a proxy configured in the OS UI is picked up without any environment variable.

Practical consequences for a firewall review:

- With a proxy set, the only host MRCode's core needs to reach is the proxy itself.
- To keep the marketplace reachable but route it around a proxy, set `NO_PROXY` to include `marketplace.visualstudio.com` and `.gallerycdn.vsassets.io`.
- To remove proxying entirely, unset the variables; MRCode offers no in-app proxy setting, despite the `http.proxy` snippet in the troubleshooting page.

## TLS and corporate certificate authorities

`reqwest` is built with its default TLS backend (`default-tls`), which resolves to `native-tls 0.2.18` (`Cargo.lock:3224`), i.e. the platform TLS stack: Secure Transport on macOS, SChannel on Windows, OpenSSL on Linux. There is no CA override in MRCode: nothing in the tree calls `add_root_certificate`, sets `danger_accept_invalid_certs`, or reads `SSL_CERT_FILE`.

A corporate TLS-inspecting proxy is therefore trusted by trusting its CA in the operating system store, which differs per platform:

| OS | Where to install the CA |
|---|---|
| macOS | Add the certificate to the **System** keychain and mark it *Always Trust* (`Keychain Access` or `security add-trusted-cert -d -k /Library/Keychains/System.keychain ca.pem`). Secure Transport does not read `~/.config` style bundles. |
| Windows | Import into **Trusted Root Certification Authorities** for the machine (`certutil -addstore -f Root ca.pem`, or Group Policy). SChannel reads the machine store. |
| Linux | Drop the PEM in `/usr/local/share/ca-certificates/` and run `update-ca-certificates`; OpenSSL reads `/etc/ssl/certs` by default. |

Untested nuance: whether a Linux build also honours the `SSL_CERT_FILE`/`SSL_CERT_DIR` variables depends on OpenSSL's default verify paths, which MRCode does not alter. This was not exercised here, so prefer the system store.

## A minimal allow list

For a deployment that keeps the marketplace and nothing else:

| Allow | Port | Reason |
|---|---|---|
| `marketplace.visualstudio.com` | 443 | Marketplace search and metadata |
| `*.gallerycdn.vsassets.io` | 443 | `.vsix` downloads (and icons, if the CSP is ever widened) |
| `api.github.com` | 443 | MRCode Marketplace repository tree listing |
| `github.com` | 443 | MRCode Marketplace directory fallback listing |
| `raw.githubusercontent.com` | 443 | MRCode Marketplace manifests, icons, and `.vsix` downloads |
| your proxy host | as configured | If `HTTPS_PROXY`/`ALL_PROXY` is set |

Everything else can be denied for the MRCode process itself. Extensions and language servers need whatever their own functionality requires, which is a decision for whoever approves those extensions.

## How this page was verified

Checked against `main` at the commit this page was added to, by reading:

- the two marketplace clients (`src-tauri/src/marketplace/mod.rs`, `crates/mrcode-session/src/marketplace.rs`) and every caller (`src-tauri/src/commands/extension_ops.rs`, `src-tauri/src/session/extensions.rs`, `crates/mrcode-session/src/extensions.rs`);
- `src-tauri/tauri.conf.json` (updater block, CSP, bundle contents) and the dependency manifests for an updater plugin;
- the extension-host sandbox (`crates/mrcode-extension-host/src/sandbox.rs`, `manager.rs`) and its per-platform branches;
- a repository-wide grep for `http://`/`https://`, HTTP clients (`reqwest`, `ureq`, `fetch`, `axios`), proxy variables, TLS overrides, and telemetry;
- a live `POST` to the gallery API to observe the actual `.vsix` host, and the `reqwest 0.11.27` documentation and `proxy.rs` source for its environment-variable handling.

### Unverified or out of scope

- **OS-level proxy detection** in `reqwest` (macOS SystemConfiguration, Windows registry) was read from upstream source, not exercised on those platforms against MRCode.
- **Linux TLS trust via `SSL_CERT_FILE`** — see the note above.
- **Extension and language-server traffic** cannot be enumerated here: it is whatever those third-party programs do. The extension host's network access is unrestricted on macOS and Windows as described, but no inventory of extension behaviour is attempted.
- **Future marketplace hosts.** The `.vsix` host is chosen by Microsoft's API response, not by MRCode.

## Keeping this page accurate

The endpoint constant in both marketplace modules carries a comment pointing here, so a new endpoint added next to it is a prompt to document it. If you add an HTTP client, a background check, or an update feed to MRCode, add a row to the table above in the same pull request — a firewall rule built from an out-of-date page is worse than no page.
