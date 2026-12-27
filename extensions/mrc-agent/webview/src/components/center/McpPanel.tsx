import { useState, type FormEvent } from 'react';
import { IconPlus } from '@tabler/icons-react';
import { ScopeToggle } from './ScopeToggle';
import { statusTone } from './helpers';
import type { AgentCenterModel } from './useAgentCenterData';

function splitCommandLine(input: string): string[] {
  const args: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(input)) !== null) {
    args.push(match[1] ?? match[2] ?? match[3] ?? '');
  }
  return args;
}

export function McpPanel({ center }: { center: AgentCenterModel }) {
  const {
    toggleFeature,
    mcpRows,
    mcpScopeCounts,
    mcpResourceRows,
    togglingFeature,
    creatingFeature,
    createMcpServer,
    scope,
    setScope,
    hasWorkspace,
    workspaceRoot,
    configSources,
    error,
  } = center;
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<'local' | 'remote'>('local');
  const [command, setCommand] = useState('');
  const [url, setUrl] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const serverName = name.trim();
    if (!serverName) {
      setFormError('Server name is required.');
      return;
    }
    let config: Record<string, unknown>;
    if (type === 'local') {
      const args = splitCommandLine(command.trim());
      if (args.length === 0) {
        setFormError('Command is required for a local MCP server.');
        return;
      }
      config = { type: 'local', command: args };
    } else {
      const remoteUrl = url.trim();
      if (!remoteUrl) {
        setFormError('URL is required for a remote MCP server.');
        return;
      }
      config = { type: 'remote', url: remoteUrl };
    }
    if (!enabled) config.disabled = true;
    const ok = await createMcpServer({ name: serverName, config });
    if (ok) {
      setName('');
      setCommand('');
      setUrl('');
      setEnabled(true);
      setShowForm(false);
    }
  }

  return (
    <div className="opencode-section">
      <ScopeToggle
        scope={scope}
        onChange={setScope}
        hasWorkspace={hasWorkspace}
        counts={mcpScopeCounts}
      />
      <p className="opencode-note">
        {scope === 'workspace'
          ? 'MCP servers defined in this workspace config override global servers with the same name.'
          : 'MCP servers available globally across workspaces.'}
      </p>
      <div className="opencode-config-head">
        <div className="opencode-row-main">
          <strong>{scope === 'workspace' ? 'Workspace MCP servers' : 'Global MCP servers'}</strong>
          <span>{configSources[scope].path || 'Config file path unavailable'}</span>
        </div>
        <button
          type="button"
          className="opencode-btn primary"
          onClick={() => setShowForm((open) => !open)}
          disabled={creatingFeature || (scope === 'workspace' && !workspaceRoot)}
        >
          <IconPlus size={14} /> Add server
        </button>
      </div>

      {showForm && (
        <form className="opencode-card" onSubmit={(event) => void handleSubmit(event)}>
          <div className="opencode-inline-form">
            <input
              className="opencode-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Server name (e.g. context7)"
              aria-label="MCP server name"
              disabled={creatingFeature}
            />
            <select
              className="opencode-input"
              value={type}
              onChange={(event) => setType(event.target.value as 'local' | 'remote')}
              aria-label="MCP server type"
              disabled={creatingFeature}
            >
              <option value="local">Local (stdio command)</option>
              <option value="remote">Remote (HTTP URL)</option>
            </select>
          </div>
          {type === 'local' ? (
            <input
              className="opencode-input"
              value={command}
              onChange={(event) => setCommand(event.target.value)}
              placeholder='Command, e.g. npx -y @modelcontextprotocol/server-everything'
              aria-label="MCP server command"
              disabled={creatingFeature}
            />
          ) : (
            <input
              className="opencode-input"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://mcp.example.com/mcp"
              aria-label="MCP server URL"
              disabled={creatingFeature}
            />
          )}
          <label className="opencode-check-row">
            <span>Connect immediately (leave disabled to save without connecting)</span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              disabled={creatingFeature}
            />
          </label>
          {(formError || error) && (
            <div className="opencode-error">{formError || error}</div>
          )}
          <div className="opencode-actions">
            <button
              type="submit"
              className="opencode-btn primary"
              disabled={creatingFeature || !name.trim()}
            >
              {creatingFeature ? 'Creating…' : 'Create MCP server'}
            </button>
            <button
              type="button"
              className="opencode-btn"
              onClick={() => setShowForm(false)}
              disabled={creatingFeature}
            >
              Cancel
            </button>
          </div>
          <p className="opencode-note">
            Writes the server under <code>mcp.servers</code> in the {scope} OpenCode config.
          </p>
        </form>
      )}

      {error && !showForm && <div className="opencode-error">{error}</div>}

      <h4>Servers</h4>
      <div className="opencode-list">
        {mcpRows.map((server) => {
          const key = `mcp:${server.name}`;
          const pending = togglingFeature === key;
          return (
            <div className="opencode-row opencode-feature-row" key={server.name}>
              <div className="opencode-row-main">
                <strong>{server.name}</strong>
                {server.summary && <span>{server.summary}</span>}
                {server.error && <p>{server.error}</p>}
              </div>
              <span
                className={`opencode-state-badge state-${
                  pending ? 'warn' : statusTone(server.status)
                }`}
              >
                {pending ? 'Saving…' : server.statusLabel}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={server.enabled}
                aria-label={`${server.enabled ? 'Disable' : 'Enable'} ${server.name}`}
                className={`opencode-switch${server.enabled ? ' on' : ''}`}
                disabled={togglingFeature !== null || creatingFeature}
                onClick={() => void toggleFeature('mcp', server.name, !server.enabled)}
              >
                <span />
              </button>
            </div>
          );
        })}
        {mcpRows.length === 0 && (
          <div className="opencode-empty">
            No {scope === 'workspace' ? 'workspace' : 'global'} MCP servers.
          </div>
        )}
      </div>
      <h4>Resources</h4>
      {mcpResourceRows.length > 0 ? (
        <div className="opencode-list">
          {mcpResourceRows.map((resource) => (
            <div className="opencode-row opencode-feature-row" key={resource.key}>
              <div className="opencode-row-main">
                <strong>{resource.name}</strong>
                <span>
                  {resource.server}
                  {resource.uri ? ` · ${resource.uri}` : ''}
                </span>
                {resource.description && <p>{resource.description}</p>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="opencode-empty">No MCP resources reported.</div>
      )}
    </div>
  );
}
