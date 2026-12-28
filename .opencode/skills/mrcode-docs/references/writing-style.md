# Documentation Writing Style

The target reader is a VS Code user, an MRCode developer, or an extension author. Match the clarity and structure of VS Code documentation.

## Voice and tone

- Direct, second person: "You can open…", "Click **Install**."
- Present tense for behavior, imperative for steps.
- Short paragraphs; prefer tables and bullet lists for reference material.
- No marketing fluff or vague claims. Explain *what*, *where*, and *why*.
- Do not invent features, labels, defaults, or shortcuts — verify in the source code or `package.json` contributions.

## Page structure

- **Frontmatter** at the top: `title` and `description` (1 sentence). Landing page adds `hide: [navigation, toc]`.
- **H1** matching the title (only one H1).
- Start with 1–3 sentences stating what the feature is and why it matters.
- Use `##` for major sections and `###` for sub-sections. Avoid skipping levels.
- End substantial pages with **Next steps** / **Related** links.
- Include a visual or example (code, table, screenshot placeholder) early in feature pages.

## Formatting

- UI labels in **bold** with the exact text: **Command Palette**, **Install**, **Open Agent**.
- Menu paths with arrows: `Activity Bar → MRCode Agent → Chat tab`.
- Settings and commands in backticks with exact keys: `mrc-agent.binaryPath`, `mrc-agent.generateCommitMessages`.
- Keyboard shortcuts with `++...++` keys extension: `++ctrl+shift+p++`, `++ctrl+alt+a++`.
- Code blocks always specify a language: `bash`, `json`, `typescript`, `text`.
- Use Material icon shortcodes (`:material-rocket-launch:`) in landing cards / headings where appropriate.
- Use admonitions for warnings/tips/notes:
  - `!!! note`, `!!! tip`, `!!! warning`
  - Screenshot placeholders use `!!! screenshot "Where"`.
- Use tables for settings, commands, shortcuts, comparisons, and status.
- Use Mermaid (` ```mermaid `) for simple architecture/flow diagrams.

## Links

- Internal links are relative paths to `.md` files: `[Installation](installation.md)`, `[Agent settings](../agent/settings.md)`, `[Section](page.md#anchor)`.
- Anchors come from headings, lowercased with punctuation removed (e.g. `## Auto Approve settings` → `#auto-approve-settings`).
- External links are plain HTTPS URLs. Avoid linking to private docs.
- Every new page must be reachable from nav and at least one in-content link.

## Accuracy checklist

- Setting names, defaults, scopes, enum values — copy from `contributes.configuration` / config schema.
- Command IDs and titles — copy from `contributes.commands` or the command registry.
- Keybindings — copy from `contributes.keybindings` or default keybinding registry (`when` clauses included).
- UI labels — match the actual component strings (case-sensitive).
- File paths and commands — test them or verify in package scripts.
- Version numbers — use the current `package.json` / `Cargo.toml` version.

## Updating existing pages

- Change prose rather than appending contradictory notes.
- Update tables in place; do not leave obsolete rows.
- If a workflow/UI changed, revise steps and screenshot placeholders (the old screenshot may now be wrong).
- Keep `docs/` and `documentation/docs/` from drifting on developer-facing contracts.

## Screenshots

Never write "TODO: screenshot". Use the placeholder format in `references/screenshots.md` so the build stays clean and the capture instructions are discoverable in `contributing/screenshots.md`.
