---
title: Git Commit Messages
description: Generate semantic, split commit messages from working-tree changes with MRCode Agent.
---

# Git Commit Messages

MRCode Agent can analyse your working-tree changes and propose one or more **semantic commits** grouped by logical change, following Conventional Commits (`feat`, `fix`, `refactor`, `perf`, `docs`, `style`, `test`, `build`, `ci`, `chore`).

---

## Generate commit messages

1. Make sure your repository has uncommitted changes (staged or unstaged).
2. Open the Command Palette (++ctrl+shift+p++).
3. Run **MRCode Agent: Generate Commit Messages**.
4. The agent reads the git status and diff and asks OpenCode to split the changes into logical commits.
5. When the plan is ready, pick a suggestion; the chosen message is copied to the clipboard and a notification **Commit message copied to clipboard** appears.

```text
Example output

feat(agent): add /btw side-question composer
fix(git): include untracked files in status refresh
docs: update remote server setup guide
```

![Command Palette → MRCode Agent: Generate Commit Messages → generated commit suggestions](../assets/screenshots/agent/git-commit-messages.png)

---

## VS Code Source Control button

When the extension runs inside VS Code, the MRCode Agent logo button appears in the **Source Control** view title (above the commit message box). Click it to generate a commit message for the staged changes and place it directly in the commit message input. If nothing is staged, the extension uses the working-tree changes instead. While generation is running, the button changes to a stop button so you can cancel it.

## Split commits

If the working tree contains unrelated changes, the generator returns a **commit plan** — several suggestions covering different groups of files. Review the file lists in each suggestion, commit those files separately, and use the corresponding message for each commit.

---

## Stop a generation

If the generation is taking too long, run **MRCode Agent: Stop Commit Message Generation** from the Command Palette. The command cancels all active commit generations.

---

## No changes

If there is nothing to commit, the command notifies **No git changes found.** Stage or modify files first.

---

## Requirements

- The workspace must be a Git repository.
- The OpenCode server must be running and a model configured; the extension uses the active agent/model for the generation.
- Large diffs are truncated by the model context. On very large change sets, only up to 200 files are listed to the model and remaining files are attached automatically to the last suggestion; review the generated file lists carefully.

![Source Control view with working-tree changes and a generated commit message pasted in the message box](../assets/screenshots/agent/git-commit-source-control.png)

---

## Next steps

- [Agent sidebar](chat-sidebar.md)
- [Permissions and Auto Approve](permissions.md)
- [Agent Settings](settings.md)
