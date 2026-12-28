# Screenshot Capture Checklist

## Before capture
- [ ] App is on the current feature branch and the latest UI changes are visible.
- [ ] Theme is the default dark theme; font size is readable (default zoom).
- [ ] No secrets, private paths, or unrelated windows are visible.
- [ ] Window/panel sizes make the relevant controls visible without scrolling.

## During capture
- [ ] Follow the placeholder title (exact UI path) and body (what to show).
- [ ] Full-window shots include the Activity Bar, sidebar, editor, panel, and status bar where relevant.
- [ ] Sidebar/menu shots keep enough context (header/toolbar/tab bar) to locate the feature.
- [ ] Annotated shots use clearly readable callouts.

## After capture
- [ ] File saved at `documentation/docs/assets/screenshots/<area>/<name>.png`.
- [ ] Placeholder replaced with a relative Markdown image link.
- [ ] `contributing/screenshots.md` table refreshed with `update-screenshot-guide.py`.
- [ ] `verify-docs.sh` passes with no warnings.
- [ ] Prose still matches the image (labels, defaults, steps).
