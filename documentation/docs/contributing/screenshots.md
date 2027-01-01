---
title: Screenshots Guide
description: How screenshot placeholders work in the MRCode documentation and the full list of screenshots to capture.
---

# Screenshots Guide

All current documentation pages use real screenshots stored under `documentation/docs/assets/screenshots/`. When you add a new page or change the UI, use the placeholder convention below to mark new captures that are still needed.

---

## Placeholder convention

A placeholder looks like this in Markdown:

```markdown
<!-- SCREENSHOT: screenshots/agent/chat-sidebar.png -->
!!! screenshot "Activity Bar → Agent icon → Chat tab with a running session"
    Capture the streaming text, an expanded tool call, and the Stop button.
```

- The **file name** after `SCREENSHOT:` is the target path relative to `documentation/docs/assets/`.
- The **admonition title** tells you where in the UI to go (the exact feature/route).
- The **body** explains what must be visible in the capture.

The custom `screenshot` admonition is styled in `documentation/stylesheets/extra.css` and renders as a yellow camera box, so the site builds cleanly while screenshots are pending.

---

## How to add a screenshot

1. Capture the feature following the placeholder instruction.
2. Save the image as PNG (or WebP/JPEG) at `documentation/docs/assets/<path>`, for example `documentation/docs/assets/screenshots/agent/chat-sidebar.png`.
3. Replace the placeholder block with a normal image using a path relative to the page:

    ```markdown
    ![Agent sidebar with a running session](../assets/screenshots/agent/chat-sidebar.png)
    ```

    From a page one folder deep (for example `agent/chat-sidebar.md`), the relative path is `../assets/screenshots/...`; from `user-guide/` use `../assets/...`. From the root `index.md`, use `assets/screenshots/...`.
4. Rebuild and check the page: `mkdocs build --strict` (from `documentation/`).

!!! tip "Image checklist"
    - Use the default dark theme unless the placeholder says otherwise.
    - Capture at 2× scale on HiDPI displays or at least 1440 px wide for full-window shots.
    - Blur or replace any secrets, tokens, and personal paths.
    - Crop to the relevant region for sidebar/menu shots; keep the full window for layout shots.

---

## Pending screenshots

Pending captures are listed by the audit script below. The responsive mobile layout placeholder lives in `user-guide/ui-tour.md` (`screenshots/ui/mobile-layout.png`), and the Explorer context menu placeholder lives in `user-guide/navigation.md` (`screenshots/ui/explorer-context-menu.png`).

---

## Generating the audit script

To check whether any placeholders remain:

```bash
cd documentation/docs
grep -rn "SCREENSHOT:" --include="*.md" . | grep -v contributing/screenshots.md
```

Keep the `screenshot` admonition style and the placeholder format for future pages.
