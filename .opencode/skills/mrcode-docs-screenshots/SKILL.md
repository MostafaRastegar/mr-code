---
name: mrcode-docs-screenshots
description: Capture, replace, and audit screenshots for the MRCode documentation site. Use when adding a screenshot placeholder for new/changed UI, when asked to fill in or update screenshots, when a screenshot is missing or stale, or before publishing docs. Works with documentation/docs/assets/screenshots and the custom `screenshot` admonition.
---

# Documentation Screenshots

Screenshots for the docs site are tracked as structured placeholders until they are captured. Full conventions and the generated pending list live in `documentation/docs/contributing/screenshots.md`.

Read `.opencode/skills/mrcode-docs/references/screenshots.md` first — it defines the placeholder format, paths, naming, and capture guidelines.

## Workflow

### When adding a screenshot for new/changed UI

1. Open the page that documents the feature under `documentation/docs/`.
2. Add a placeholder directly after the relevant section/prose:

   ```markdown
   <!-- SCREENSHOT: screenshots/<area>/<name>.png -->
   !!! screenshot "Exact UI path → feature state"
       What must be visible in the capture.
   ```

3. Use the area folders: `home`, `getting-started`, `user-guide`, `ui`, `agent`, `extensions`, `browser`, `remote`, `guides`.
4. Describe the **exact address** of the feature (Activity Bar → item, Command Palette command, menu path, panel/tab, shortcut).
5. Run `python3 .opencode/skills/mrcode-docs/scripts/update-screenshot-guide.py` to refresh the pending table.
6. Run `.opencode/skills/mrcode-docs/scripts/verify-docs.sh` to keep the strict build green.

### When replacing a placeholder with a real image

1. Capture the screenshot exactly as the placeholder asks.
2. Save it to `documentation/docs/assets/screenshots/<area>/<name>.png` (or `.webp`/`.jpg`; keep the file name consistent and update the placeholder/guide reference).
3. Replace the placeholder block with:

   ```markdown
   ![Short description](../assets/screenshots/<area>/<name>.png)
   ```

   From the root `index.md`, the path is `assets/screenshots/...`; from one-folder-deep pages it is `../assets/screenshots/...`.
4. Remove the completed row from `documentation/docs/contributing/screenshots.md` by running:

   ```bash
   python3 .opencode/skills/mrcode-docs/scripts/update-screenshot-guide.py
   ```

5. Run `.opencode/skills/mrcode-docs/scripts/verify-docs.sh`.
6. If the image changes documentation claims, update the prose too.

### Auditing

```bash
# all pending placeholders with file and line
.opencode/skills/mrcode-docs/scripts/audit-screenshots.sh

# list dangling image links that point to missing files under assets/
python3 - <<'PY'
import re, pathlib
docs = pathlib.Path("documentation/docs")
missing = []
for page in docs.rglob("*.md"):
    for m in re.finditer(r"!\[[^\]]*\]\(([^)]+)\)", page.read_text()):
        target = (page.parent / m.group(1)).resolve()
        if not target.exists():
            missing.append((page, m.group(1)))
for page, target in missing:
    print(f"{page}: {target}")
PY
```

## Capture rules

- Default dark theme; full window ≥ 1440 px wide (2× on HiDPI) or crop to the relevant region for menus/sidebars.
- Show realistic content; avoid blank/empty states unless the placeholder requests it.
- Never expose tokens, API keys, private repo names, or personal paths — blur or replace them.
- Keep UI labels and version/status badges current; retake stale screenshots when the UI changes.
- Do not commit generated site output (`documentation/site/`).
