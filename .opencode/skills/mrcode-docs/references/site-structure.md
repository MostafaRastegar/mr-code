# Documentation Site Structure

The site is **MkDocs Material** in `documentation/`. Config: `documentation/mkdocs.yml`. Build output: `documentation/site/` (git-ignored). Published at `https://dmware-net.github.io/mrcode/` via `.github/workflows/docs.yml`.

## Directory layout

```text
documentation/
  mkdocs.yml                    # site config, theme, markdown extensions, nav
  requirements.txt              # mkdocs, mkdocs-material, minify, pymdown-extensions, pygments
  overrides/main.html           # announcement banner (version)
  stylesheets/extra.css         # hero, feature cards, badge, screenshot admonition, etc.
  javascripts/extra.js          # external link target handling
  docs/
    index.md                    # landing page (hide: navigation, toc)
    getting-started/            # installation, quick-start, browser-mode, remote-server, first-project, migrating-from-vscode
    user-guide/                 # ui-tour, editor-features, navigation, search, integrated-terminal,
                                # git-integration, debugging, layouts, settings-and-configuration,
                                # keyboard-shortcuts, themes-and-appearance, multi-root-workspaces
    agent/                      # MRCode Agent: overview, installation, quick-start, chat-sidebar, composer,
                                # ask-mode-btw, context-commands, agent-center, permissions,
                                # git-commit-messages, settings, troubleshooting
    extensions/                 # installing-extensions, managing-extensions, marketplace, recommended-extensions
    extension-development/      # VS Code API / extension authoring docs
    architecture/               # overview, ipc, rust backend, extension system, lsp, ui, remote, security, ...
    guides/                     # remote-ssh
    contributing/               # build, dev setup, testing, style, PRs, release, screenshots
    reference/                  # CLI, configuration, shortcuts, Tauri commands, IPC protocol, network, compatibility
    includes/abbreviations.md   # auto-appended abbreviations (not a nav page)
    assets/screenshots/<area>/  # screenshots referenced from pages (placeholder folders exist)
```

## Adding a page

1. Create `documentation/docs/<section>/<slug>.md` with frontmatter:

   ```markdown
   ---
   title: Page Title
   description: One-sentence summary used for search/social meta.
   ---
   ```

2. Add it under the right section in `mkdocs.yml` `nav:` (preserve order and indentation).
3. Link to it from at least one related page (use a relative `.md` link, e.g. `[Layouts](layouts.md)` or `[Agent](../agent/overview.md)`).
4. Add screenshot placeholders if the page documents screens (see `references/screenshots.md`).
5. Run `.opencode/skills/mrcode-docs/scripts/verify-docs.sh`.

## Landing page conventions

`index.md` uses a custom hero + mode cards + feature cards grid + popular destinations table. Keep it aligned with `code.visualstudio.com/docs` style: concise, link-rich, feature cards with icons (`:material-*:`).

Useful custom classes defined in `stylesheets/extra.css`:

- `.docs-hero`, `.hero-subtitle`, `.hero-buttons`, `.hero-note`
- `.mode-grid`, `.mode-card`
- `.feature-grid`, `.feature-card`
- `.badge-row`, `.badge`
- `.screenshot-frame`
- Admonition type `screenshot` (yellow dashed camera box)

Factory pattern: use `!!! screenshot "Feature → Location"` with an indented capture instruction.

## Markdown extensions available

`admonition`, `attr_list`, `def_list`, `footnotes`, `md_in_html`, `tables`, `toc` (permalink, depth 3), `pymdownx.details`, `pymdownx.highlight`, `pymdownx.inlinehilite`, `pymdownx.keys` (use `++ctrl+shift+p++` for key caps), `pymdownx.superfences` (with Mermaid), `pymdownx.tabbed` (content tabs), `pymdownx.tasklist`, `pymdownx.snippets`.

## Nav ordering

`Home → Getting Started → User Guide → Agent → Extensions → Extension Development → Architecture → Guides → Contributing → Reference → FAQ → Troubleshooting → Roadmap → Changelog`

When adding a new section, add a section group in nav (not just loose pages) and link it from the landing page.

## Publishing

`.github/workflows/docs.yml` runs on pushes to `main` touching `documentation/**` or the workflow file:

1. `pip install -r documentation/requirements.txt`
2. `cd documentation && mkdocs build --strict`
3. uploads `documentation/site` and deploys to GitHub Pages.

`site_url` must stay `https://dmware-net.github.io/mrcode/`. Repository Pages source must be **GitHub Actions**.
