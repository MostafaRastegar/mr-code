---
title: Browser Mode
description: Run MRCode as a static web app and edit local folders in Chromium browsers with the File System Access API or OPFS.
---

# Browser Mode

MRCode's frontend is a static Next.js export that can run in the browser without installing the desktop app. The same React, Monaco, and xterm.js code is used; outside Tauri, `src/lib/tauri.ts` routes commands to the browser backend.

---

## Run the frontend

```bash
npm install
npm run dev
# open http://localhost:1420
```

For a production build:

```bash
npm run build
npm run preview
# serves the static export in out/
```

Because the site is a static export, it can be hosted on any static web host, but the **File System Access API requires a secure context** (`http://localhost`/`127.0.0.1` or HTTPS).

![Browser → Chrome/Edge at localhost:1420 → Open Folder picks a real folder](../assets/screenshots/browser/browser-local-folder.png)

---

## Open a local folder

1. Click **Open Folder** in the Explorer.
2. Pick a folder with the browser's directory picker (`showDirectoryPicker` with read/write mode).
3. MRCode registers the folder as a workspace root and shows it under Explorer.

### OPFS fallback

If the browser does not support `showDirectoryPicker`, MRCode falls back to an **OPFS** workspace under the fixed path `/browser/BrowserWorkspace`. You can edit, create, and search files there, and the workspace is restored after reload.

![Browser → Explorer → Open Folder action and folder picker](../assets/screenshots/browser/browser-open-folder.png)

---

## What works locally in the browser

| Feature | Browser local folder |
|---|---|
| Open/read/write files | ✅ |
| Create, rename, delete, copy files/folders | ✅ |
| Search files and search/replace in files | ✅ |
| Save / Save As | ✅ via browser pickers |
| Workspace restore after reload | ✅ IndexedDB + localStorage |
| File watching for external changes | ❌ not available |
| Git | ❌ requires a remote workspace |
| Integrated terminal | ❌ requires `mrcode-server` |
| Agent / OpenCode | ❌ requires `mrcode-server` |
| Extensions marketplace | ❌ desktop app only |

### How persistence works

- Directory and file handles are stored in IndexedDB (`mrcode-browser-db`).
- Workspace metadata is stored in `localStorage`.
- Re-opening the same folder reuses the stored handle.
- After a full browser restart, the browser may ask you to grant read/write permission again.

---

## Use the remote backend from the browser

To use the terminal, Git, remote workspaces, search, and the Agent from the browser, connect to `mrcode-server`:

1. Start the server on the machine that holds the workspace (see [Remote Server](remote-server.md)).
2. In Explorer, click the **Remote Server** plug icon, or click **Offline** in the status bar.
3. In the **Remote server** dialog enter the **Server URL** and optional **Access token**, then connect.
4. Open the **Server folder path** you want to work on.

![Browser → Explorer plug icon or status bar Offline → Remote server dialog](../assets/screenshots/browser/remote-dialog-browser.png)

---

## Mobile browsers and narrow windows

MRCode's responsive mobile layout works in browser mode as well as the desktop app. At widths of **820px and below**, the Activity Bar moves to the bottom, sidebars open as drawers, the panel docks below the editor, and Settings/Extensions/palette dialogs become full-screen sheets sized for touch. Landscape orientation is recommended for comfortable code editing on phones. Local browser workspaces still require a secure context (`localhost` or HTTPS) for the File System Access API; remote workspaces work through `mrcode-server` as usual. See [Interface Tour → Narrow widths and mobile layout](../user-guide/ui-tour.md#narrow-widths-and-mobile-layout).

---

## Learn more

- [Remote Server](remote-server.md)
- [Remote Development architecture](../architecture/remote-development.md)
- [Remote SSH / Remote Server guide](../guides/remote-ssh.md)
