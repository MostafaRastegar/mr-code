# Screenshots Convention

Screenshots are **deferred**: pages contain structured placeholders with the exact feature address so anyone can capture them later.

## Placeholder format

```markdown
<!-- SCREENSHOT: screenshots/agent/chat-sidebar.png -->
!!! screenshot "Activity Bar → MRCode Agent → Chat tab with a running session"
    Capture the streamed text, an expanded tool call, and the **Stop agent** button.
```

- `screenshots/<area>/<file>.png` is relative to `documentation/docs/assets/`.
- The admonition title is the **exact UI path** to reach the state.
- The indented body tells what must be visible.
- Place the placeholder right after the section that needs the image (before or after the relevant prose).

The `screenshot` admonition is styled in `documentation/stylesheets/extra.css` and builds with `mkdocs build --strict` without warnings.

## Naming and paths

Save images under `documentation/docs/assets/screenshots/<area>/<name>.png`:

| Area | Folder | Used by |
|---|---|---|
| Landing/hero | `home/` | `index.md` |
| Getting started | `getting-started/` | `getting-started/*` |
| User guide | `user-guide/` | `user-guide/*` |
| UI tour | `ui/` | `user-guide/ui-tour.md`, `user-guide/layouts.md` |
| Agent extension | `agent/` | `agent/*` |
| Extensions | `extensions/` | `extensions/*` |
| Browser mode | `browser/` | `getting-started/browser-mode.md` |
| Remote server | `remote/` | `getting-started/remote-server.md` |
| Guides | `guides/` | `guides/remote-ssh.md` |

## Replacing a placeholder

1. Capture the screenshot following the placeholder title/body.
2. Save the image at `documentation/docs/assets/<path>`.
3. Replace the entire placeholder block with a relative image. From a page one folder deep (e.g. `agent/chat-sidebar.md`, `user-guide/editor-features.md`):

   ```markdown
   ![Agent sidebar with a running session](../assets/screenshots/agent/chat-sidebar.png)
   ```

   From the root `index.md`, use `assets/screenshots/...`.
4. Update the pending screenshot table in `documentation/docs/contributing/screenshots.md` (remove the completed row) or run the regenerate script in the screenshots skill.
5. Run `.opencode/skills/mrcode-docs/scripts/verify-docs.sh`.

## Capture guidelines

- Use the default dark theme unless the feature is theme-specific.
- Full-window shots: at least 1440 px wide (or 2× on HiDPI).
- Sidebar/menu shots: crop to the relevant region but include enough context (Activity Bar, header, or panel tab bar).
- Blur/replace tokens, secrets, personal paths, and private repository names.
- Show realistic content; avoid empty states unless the placeholder asks for one.
- For annotated shots (e.g. UI tour callouts), use consistent numbering and colors.

## Auditing

```bash
# list all pending placeholders
.opencode/skills/mrcode-docs/scripts/audit-screenshots.sh

# regenerate the table in contributing/screenshots.md
python3 .opencode/skills/mrcode-docs/scripts/update-screenshot-guide.py
```

The skill `.opencode/skills/mrcode-docs-screenshots/SKILL.md` wraps this workflow.
