import * as vscode from 'vscode';
import { InlineBlameController } from './inlineBlame';
import { GitHistoryController, cleanupTempFiles } from './panel';
import { SidebarProvider } from './sidebar';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Git History');
  const controller = new GitHistoryController(context.extensionUri, output);
  let sidebar: SidebarProvider | undefined;
  const inlineBlame = new InlineBlameController(() => {
    sidebar?.scheduleSnapshot();
  });
  sidebar = new SidebarProvider(context.extensionUri, controller, inlineBlame, output);

  const register = (command: string, action: () => Promise<void> | void): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, async () => {
        try {
          await action();
        } catch (error) {
          const text = message(error);
          output.appendLine(`[${command}] ${text}`);
          void vscode.window.showErrorMessage(`Git History: ${text}`);
        }
      })
    );
  };

  register('git.viewHistory', () => controller.viewHistory());
  register('git.viewFileHistory', () => controller.viewFileHistory());
  register('git.viewLineHistory', () => controller.viewLineHistory());
  register('git.viewAuthorHistory', () => controller.viewAuthorHistory());
  register('git.compareBranches', () => controller.compareBranches());
  register('git.compareCommits', () => controller.compareCommits());
  register('git.compareFiles', () => controller.compareFiles());
  register('git.refresh', async () => {
    inlineBlame.invalidate();
    await controller.refresh();
    sidebar?.scheduleSnapshot();
  });
  register('git.cherryPickCommit', () => controller.cherryPickCommand());
  register('git.revertCommit', () => controller.revertCommand());
  register('git.resetCommit', () => controller.resetCommand());
  register('git.createBranch', () => controller.createBranchCommand());
  register('git.createTag', () => controller.createTagCommand());
  register('git.mergeBranch', () => controller.mergeCommand());
  register('git.rebaseBranch', () => controller.rebaseCommand());
  register('git.toggleInlineBlame', async () => {
    const enabled = await inlineBlame.toggle();
    void vscode.window.showInformationMessage(
      `Git History: inline blame ${enabled ? 'enabled' : 'disabled'}`
    );
    sidebar?.scheduleSnapshot();
  });

  context.subscriptions.push(
    output,
    controller,
    inlineBlame,
    sidebar,
    vscode.window.registerWebviewViewProvider('git-history.explorer', sidebar, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );
}

export function deactivate(): void {
  void cleanupTempFiles();
}
