# MRCode Git History

View and search git log with a graph, inspect file and line history, compare branches/commits/files, and run common git operations from MRCode or VS Code.

## Features

- **Git History sidebar** – an Activity Bar container (**Git History**) with a live webview view showing the repository, branch/upstream status, working tree changes, branches, tags, recent commits, and the current line blame. From the sidebar you can stage/unstage/discard files, commit, fetch/pull/push, checkout branches, open files, and launch every history/compare/operation command.
- **Inline line blame** – the current line in the editor shows a faint attachment with the last commit author, relative date, short hash, and summary, plus a hover with the full commit details. Click or move to any line to update it.
- **Git History (git log)** with a lane graph, refs badges (branches, remotes, tags), author, date, and message search.
- **File History** (`--follow`) for the active file.
- **Line History** (git blame plus `git log -L`) for the line under the cursor.
- **Author History** for one author across branches.
- **Commit details**: full message, refs, parents, changed files with additions/deletions, and per-file diffs against the parent or the working tree.
- **View a previous copy of a file** at any commit in an editor tab.
- **Compare**:
  - branches (with swap),
  - commits,
  - a file across commits (diff shown inline in the history panel).
- **Operations** with confirmation prompts: cherry-pick, revert, reset (soft/hard), create branch/tag at a commit, checkout, merge, rebase.
- **Avatars** from GitHub or Gravatar (configurable).
- Works with standard `vscode` APIs, so it runs in MRCode and VS Code.

## Commands

- `Git History: View History (git log)` — `git.viewHistory`
- `Git History: View File History` — `git.viewFileHistory`
- `Git History: View Line History` — `git.viewLineHistory`
- `Git History: View Author History` — `git.viewAuthorHistory`
- `Git History: Compare Branches` — `git.compareBranches`
- `Git History: Compare Commits` — `git.compareCommits`
- `Git History: Compare File Across Commits` — `git.compareFiles`
- `Git History: Refresh History` — `git.refresh`
- `Git History: Cherry-pick Commit` — `git.cherryPickCommit`
- `Git History: Revert Commit` — `git.revertCommit`
- `Git History: Reset to Commit` — `git.resetCommit`
- `Git History: Create Branch at Commit` — `git.createBranch`
- `Git History: Create Tag at Commit` — `git.createTag`
- `Git History: Merge Branch` — `git.mergeBranch`
- `Git History: Rebase onto Branch` — `git.rebaseBranch`
- `Git History: Toggle Inline Blame` — `git.toggleInlineBlame`

You can add keybindings for these commands in the app's keyboard shortcuts settings.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `git-history.gitPath` | `git` | Path to the git executable. |
| `git-history.maxEntries` | `200` | Maximum number of commits loaded in a history view. |
| `git-history.showAvatars` | `true` | Show author avatars loaded from GitHub/Gravatar. |
| `git-history.allBranches` | `false` | Default "All branches" state for log/author history. |
| `git-history.inlineBlame` | `true` | Show faint inline blame (last commit and author) on the current editor line. |
| `git-history.autoRefresh` | `true` | Automatically refresh the Git History sidebar. |
| `git-history.autoRefreshInterval` | `10000` | Auto-refresh interval for the sidebar in milliseconds. |

## Development

```bash
cd extensions/git-history
npm install
npm run typecheck
npm run build
npm run package
```

Install the resulting `mrcode-git-history-1.0.0.vsix` from **Extensions → Installed → Install from VSIX...** in MRCode, or unzip its `extension/` folder into `~/.mrcode/extensions/MostafaRastegar.mrcode-git-history/`, then enable the extension.

The sidebar is a standard VS Code webview view (`git-history.explorer`) and works in both MRCode and VS Code. Every history/compare view opens in its own editor tab, so several views can stay open, be closed individually, or be dragged to another editor group. Inline blame uses standard text editor decorations.

## Notes

- Git operations run through the Node `child_process` API and report results in the panel as toasts and in the `Git History` output channel.
- Conflicts from merge/rebase/cherry-pick are reported; resolve them with your normal git workflow.
