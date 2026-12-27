import type { ConfigScope } from '../../lib/agent/api';

interface ScopeToggleProps {
  scope: ConfigScope;
  onChange: (scope: ConfigScope) => void;
  hasWorkspace: boolean;
  counts?: Partial<Record<ConfigScope, number>>;
}

export function ScopeToggle({ scope, onChange, hasWorkspace, counts }: ScopeToggleProps) {
  return (
    <div className="opencode-scope-bar" role="tablist" aria-label="Configuration scope">
      <button
        type="button"
        role="tab"
        aria-selected={scope === 'global'}
        className={`opencode-scope-btn${scope === 'global' ? ' active' : ''}`}
        onClick={() => onChange('global')}
      >
        Global
        {counts?.global !== undefined ? ` (${counts.global})` : ''}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={scope === 'workspace'}
        className={`opencode-scope-btn${scope === 'workspace' ? ' active' : ''}`}
        disabled={!hasWorkspace}
        title={
          hasWorkspace
            ? 'Workspace configuration'
            : 'Open a workspace folder to use workspace configuration'
        }
        onClick={() => onChange('workspace')}
      >
        Workspace
        {counts?.workspace !== undefined ? ` (${counts.workspace})` : ''}
      </button>
    </div>
  );
}
