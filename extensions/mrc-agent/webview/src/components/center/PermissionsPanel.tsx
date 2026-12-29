import { IconAlertTriangle } from '@tabler/icons-react';
import type { AutoApproveSettings } from '../../lib/settings-store';
import { showConfirmPrompt } from '../../stores/windowPrompt';
import type { AgentCenterModel } from './useAgentCenterData';

const GLOBAL_AUTO_APPROVE_ROWS: Array<{
  key: keyof AutoApproveSettings;
  label: string;
  description: string;
}> = [
  {
    key: 'browser',
    label: 'Use the browser',
    description: 'Allow web fetch and web search tools.',
  },
  {
    key: 'mcp',
    label: 'Use MCP servers',
    description: 'Allow MCP server tools and resources.',
  },
  {
    key: 'notifications',
    label: 'Enable notifications',
    description: 'Notify about required approvals and auto-approved commands running over 30 seconds.',
  },
];

const GLOBAL_GIT_ROWS: Array<{
  key: keyof AutoApproveSettings;
  label: string;
  description: string;
}> = [
  {
    key: 'gitCommit',
    label: 'Git commit',
    description: 'Allow git commit commands by default. Workspace settings override this.',
  },
  {
    key: 'gitPush',
    label: 'Git push',
    description:
      'Allow git push commands by default. Workspaces can override this. Force pushes and deletes still require approval.',
  },
];

export function PermissionsPanel({ center }: { center: AgentCenterModel }) {
  const { autoApprove, autoApprovePending, updateAutoApprove } = center;

  async function handleYoloToggle(next: boolean) {
    if (next) {
      const confirmed = await showConfirmPrompt(
        'Enable YOLO Mode? Every OpenCode permission request will be approved automatically, including file changes, terminal commands, browser actions, and MCP tools. OpenCode hard-deny policies are still enforced.',
        { level: 'warning', confirmLabel: 'Enable YOLO Mode', cancelLabel: 'Cancel' }
      );
      if (!confirmed) return;
    }
    await updateAutoApprove('yolo', next);
  }

  return (
    <div className="opencode-section">
      <div>
        <h4>Global permissions</h4>
        <p className="opencode-note">
          These settings apply everywhere. Workspace-specific permissions for files and commands
          are managed from the prompt box in the Agent chat.
        </p>
      </div>

      <div className="opencode-section">
        <div>
          <h4>Git permissions (default)</h4>
          <p className="opencode-note">
            Defaults for every workspace. Each workspace can override them from the prompt box.
            Force pushes, mirrored pushes, and remote branch deletes always require approval unless
            Execute all commands or YOLO Mode is on.
          </p>
        </div>
        <div className="opencode-list">
          {GLOBAL_GIT_ROWS.map((row) => {
            const pending = autoApprovePending === row.key;
            return (
              <div className="opencode-row opencode-feature-row" key={row.key} title={row.description}>
                <div className="opencode-row-main">
                  <strong>{row.label}</strong>
                  <span>{row.description}</span>
                </div>
                <span
                  className={`opencode-state-badge state-${
                    pending ? 'warn' : autoApprove[row.key] ? 'on' : 'off'
                  }`}
                >
                  {pending ? 'Saving…' : autoApprove[row.key] ? 'On' : 'Off'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoApprove[row.key]}
                  aria-label={`${autoApprove[row.key] ? 'Disable' : 'Enable'} ${row.label}`}
                  className={`opencode-switch${autoApprove[row.key] ? ' on' : ''}`}
                  disabled={autoApprovePending !== null}
                  onClick={() => void updateAutoApprove(row.key, !autoApprove[row.key], 'global')}
                >
                  <span />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className={`opencode-auto-approve-yolo${autoApprove.yolo ? ' active' : ''}`}>
        <div className="opencode-row-main">
          <strong>
            <IconAlertTriangle size={14} /> YOLO Mode
          </strong>
          <span>
            Auto-approve everything. Disables all safety checks and can run destructive actions.
          </span>
        </div>
        <span
          className={`opencode-state-badge state-${autoApprove.yolo ? 'error' : 'off'}`}
        >
          {autoApprove.yolo ? 'Active' : 'Off'}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={autoApprove.yolo}
          aria-label={`${autoApprove.yolo ? 'Disable' : 'Enable'} YOLO Mode`}
          className={`opencode-switch${autoApprove.yolo ? ' on' : ''}`}
          disabled={autoApprovePending !== null}
          onClick={() => void handleYoloToggle(!autoApprove.yolo)}
        >
          <span />
        </button>
      </div>

      <div className="opencode-list">
        {GLOBAL_AUTO_APPROVE_ROWS.map((row) => {
          const pending = autoApprovePending === row.key;
          return (
            <div className="opencode-row opencode-feature-row" key={row.key} title={row.description}>
              <div className="opencode-row-main">
                <strong>{row.label}</strong>
                <span>{row.description}</span>
              </div>
              <span
                className={`opencode-state-badge state-${
                  pending ? 'warn' : autoApprove[row.key] ? 'on' : 'off'
                }`}
              >
                {pending ? 'Saving…' : autoApprove[row.key] ? 'On' : 'Off'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={autoApprove[row.key]}
                aria-label={`${autoApprove[row.key] ? 'Disable' : 'Enable'} ${row.label}`}
                className={`opencode-switch${autoApprove[row.key] ? ' on' : ''}`}
                disabled={autoApprovePending !== null}
                onClick={() => void updateAutoApprove(row.key, !autoApprove[row.key])}
              >
                <span />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
