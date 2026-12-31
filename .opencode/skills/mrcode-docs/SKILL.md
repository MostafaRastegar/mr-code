---
name: mrcode-docs
description: Maintain the MRCode documentation site (MkDocs Material under documentation/). Use AUTOMATICALLY for ANY new feature or change to existing behavior in MRCode or its extensions — UI, settings, commands, keybindings, extensions, browser mode, remote server, architecture, APIs, the MRCode Agent extension, or contributor workflow — whenever documentation may need to be added or updated. Also use when creating/editing docs pages, updating mkdocs.yml nav, adding screenshot placeholders, or checking that the docs build passes.
---

# MRCode Documentation

The public documentation site is built from `documentation/` with **MkDocs Material** and published to GitHub Pages at `https://dmware-net.github.io/mrcode/`. `docs/` is the in-repository developer/reference notes; the docs site source lives in `documentation/docs/`.

## Mandatory workflow for every feature change

Run this workflow before finishing **any** new feature or change to an existing feature. Documentation is part of the change, not a follow-up.

1. **Identify the change surface.** List what changed: UI element, setting, command, keybinding, extension API, extension behavior, error/fix, workflow, architecture, CLI, or performance. Use `references/feature-change-map.md` to find every affected page.
2. **Read the relevant references.**
   - `references/feature-change-map.md` — code area → docs pages map and detection checklist
   - `references/site-structure.md` — nav, frontmatter, page conventions, landing page, CSS classes, admonitions
   - `references/writing-style.md` — tone, headings, code blocks, tables, links, accuracy rules
   - `references/screenshots.md` — screenshot placeholder convention and capture guide
3. **Inspect the source, not guesses.** Read the actual implementation (`src/`, `src-tauri/`, `crates/`, `extensions/`, `extension-host/`, `package.json` contributions) so names, defaults, shortcuts, labels, and paths are exact. Never document a feature that does not exist.
4. **Update or create pages under `documentation/docs/`.**
   - New page → add it to `nav:` in `documentation/mkdocs.yml`. Every page must be in nav or the strict build warns.
   - Changed setting/command/keybinding → update the reference table **and** the feature page.
   - Changed UI flow → update the user guide/Agent page and add a screenshot placeholder when the visual layout changed.
   - New extension/feature → update the landing page highlights/links if it is user-facing.
5. **Sync release notes / changelogs — never let them fall behind.**
   - Every user-visible change (`feat`, `fix`, `perf`, or a release/version bump) MUST get an entry in **both** `CHANGELOG.md` at repo root and `documentation/docs/changelog.md` under the matching version (or `Unreleased`), using `Added / Changed / Fixed` sections.
   - Before finishing, compare versions in `package.json` and each `extensions/*/package.json` against the entries in `CHANGELOG.md`, `documentation/docs/changelog.md`, and each `extensions/*/CHANGELOG.md`. Add any missing release/version entry and update `Unreleased` compare links in `documentation/docs/changelog.md` so the newest tag is the base.
   - Release notes must be accurate against the actual code and versions — never leave a shipped/version-bumped change undocumented or copy stale version numbers.
6. **Add screenshot placeholders for any UI / feature location that needs a picture.** Use the exact feature address (e.g. `Activity Bar → MRCode Agent → Chat tab → permission card`). See `references/screenshots.md`.
7. **Verify.** Run:
   ```bash
   .opencode/skills/mrcode-docs/scripts/verify-docs.sh
   ```
   This runs `mkdocs build --strict` (installing MkDocs into a temp venv if needed) and audits screenshot placeholders. Fix every warning; strict mode fails on broken links, missing nav files, and unknown anchors.
8. **Commit docs together with the code change** (unless the user asks for a separate commit). Use a conventional message such as `docs(agent): document /btw composer` or `feat(...): ... and docs`.

## Quick decision table

| If the change… | Then… |
|---|---|
| adds/changes a setting | update the settings reference page (`user-guide/settings-and-configuration.md` or `agent/settings.md`), its feature page, and any config table in `reference/configuration-options.md` |
| adds/changes a command or keybinding | update `reference/keyboard-shortcuts-reference.md` (and `user-guide/keyboard-shortcuts.md` if user-facing), the extension page (`agent/settings.md` / `agent/context-commands.md`), and any feature page |
| changes the UI layout/labels | update the matching user-guide/Agent page and add/replace a screenshot placeholder |
| adds a new page | create the `.md` with frontmatter, add it to `mkdocs.yml` nav, link it from a related page or the landing page |
| adds a new extension | update `extensions/recommended-extensions.md`, create/update its docs section, update `mkdocs.yml` nav and landing feature cards |
| changes browser mode / remote server behavior | update `getting-started/browser-mode.md`, `getting-started/remote-server.md`, `guides/remote-ssh.md`, `architecture/remote-development.md`, and reference pages as relevant |
| changes architecture/IPC/crates | update `architecture/*.md`, `reference/ipc-protocol.md`, `reference/tauri-commands.md`, and `docs/` notes where applicable |
| fixes a confusing error | update `troubleshooting.md` and the relevant feature/Agent troubleshooting page |
| changes only internal implementation with no user/dev-visible effect | no docs change required; note that in the final response |

## Rules

- Write docs in **English** (the site language), except where the user explicitly requests another language.
- Never edit generated output (`documentation/site/` is ignored and built by MkDocs).
- Keep `docs/` (repo reference notes) and `documentation/` (published site) consistent when a developer-facing contract changes.
- Keep all internal links relative with `.md` targets so `mkdocs build --strict` validates them.
- Do not break existing anchors; if a heading is renamed, update every page that links to it.
- Keep the landing page (`documentation/docs/index.md`) in sync with major new sections.
- Do not remove screenshots or placeholders unless the feature is removed.
- Release notes are mandatory and must stay in sync: every feature/fix/release updates both `CHANGELOG.md` and `documentation/docs/changelog.md` (plus `extensions/*/CHANGELOG.md` for extension changes) with accurate versions and compare links. Never defer changelog entries to release time.
- For screenshot work specifically, load `.opencode/skills/mrcode-docs-screenshots/SKILL.md` for the full capture-and-replace workflow.

## Key files

- `documentation/mkdocs.yml` — site config and nav (single source of truth for page order)
- `documentation/docs/index.md` — landing page (VS Code docs style)
- `documentation/docs/getting-started/` — install, quick start, browser mode, remote server, migration
- `documentation/docs/user-guide/` — UI tour, editor, terminal, Git, debugging, layouts, settings, themes
- `documentation/docs/agent/` — MRCode Agent extension (`extensions/mrc-agent`)
- `documentation/docs/extensions/` — installing, managing, marketplace, recommended extensions
- `documentation/docs/architecture/` — crates, IPC, extension system, remote backend, security
- `documentation/docs/reference/` — CLI, configuration, shortcuts, IPC protocol, compatibility
- `documentation/docs/contributing/screenshots.md` — generated list of pending screenshots
- `documentation/stylesheets/extra.css` — landing/feature/screenshot-admonition styles
- `.github/workflows/docs.yml` — GitHub Pages build and deploy
