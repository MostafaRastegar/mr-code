import { useState, type FormEvent } from 'react';
import { IconPlus } from '@tabler/icons-react';
import { ScopeToggle } from './ScopeToggle';
import type { AgentCenterModel } from './useAgentCenterData';

export function SkillsPanel({ center }: { center: AgentCenterModel }) {
  const {
    skillRows,
    skillScopeCounts,
    toggleFeature,
    togglingFeature,
    scope,
    setScope,
    hasWorkspace,
    workspaceRoot,
    configSources,
    createSkill,
    creatingFeature,
    error,
  } = center;
  const [showForm, setShowForm] = useState(false);
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [content, setContent] = useState('');

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const ok = await createSkill({ id, name, description, content });
    if (ok) {
      setId('');
      setName('');
      setDescription('');
      setContent('');
      setShowForm(false);
    }
  }

  return (
    <div className="opencode-section">
      <ScopeToggle
        scope={scope}
        onChange={setScope}
        hasWorkspace={hasWorkspace}
        counts={skillScopeCounts}
      />
      <p className="opencode-note">
        {scope === 'workspace'
          ? 'Skills available in this workspace. Enable or disable skills by writing policies to the workspace config.'
          : 'Skills available globally. Enable or disable skills by writing policies to the global config.'}
      </p>
      <div className="opencode-config-head">
        <div className="opencode-row-main">
          <strong>{scope === 'workspace' ? 'Workspace skills' : 'Global skills'}</strong>
          <span>{configSources[scope].path || 'Config file path unavailable'}</span>
        </div>
        <button
          type="button"
          className="opencode-btn primary"
          onClick={() => setShowForm((open) => !open)}
          disabled={creatingFeature || (scope === 'workspace' && !workspaceRoot)}
        >
          <IconPlus size={14} /> Add skill
        </button>
      </div>

      {showForm && (
        <form className="opencode-card" onSubmit={(event) => void handleSubmit(event)}>
          <div className="opencode-inline-form">
            <input
              className="opencode-input"
              value={id}
              onChange={(event) => setId(event.target.value)}
              placeholder="Skill ID (e.g. git-release)"
              aria-label="Skill ID"
              disabled={creatingFeature}
            />
            <input
              className="opencode-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Display name (optional)"
              aria-label="Skill display name"
              disabled={creatingFeature}
            />
          </div>
          <input
            className="opencode-input"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Description — when should the agent use this skill?"
            aria-label="Skill description"
            disabled={creatingFeature}
          />
          <textarea
            className="opencode-input opencode-skill-content"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="Skill instructions (Markdown)"
            aria-label="Skill instructions"
            rows={8}
            disabled={creatingFeature}
          />
          <div className="opencode-actions">
            <button
              type="submit"
              className="opencode-btn primary"
              disabled={creatingFeature || !id.trim()}
            >
              {creatingFeature ? 'Creating…' : 'Create skill'}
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
            Writes {scope === 'workspace' ? '.opencode/skills/<id>/SKILL.md' : '~/.config/opencode/skills/<id>/SKILL.md'}.
          </p>
        </form>
      )}

      {error && <div className="opencode-error">{error}</div>}

      <div className="opencode-list">
        {skillRows.map((skill) => {
          const key = `skill:${skill.resource}`;
          const pending = togglingFeature === key;
          return (
            <div className="opencode-row opencode-feature-row" key={skill.resource}>
              <div className="opencode-row-main">
                <strong>{skill.name}</strong>
                {skill.description && <p>{skill.description}</p>}
                {skill.path && <span>{skill.path}</span>}
              </div>
              <span
                className={`opencode-state-badge state-${
                  pending ? 'warn' : skill.enabled ? 'on' : 'off'
                }`}
              >
                {pending ? 'Saving…' : skill.enabled ? 'Enabled' : 'Disabled'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={skill.enabled}
                aria-label={`${skill.enabled ? 'Disable' : 'Enable'} ${skill.name}`}
                className={`opencode-switch${skill.enabled ? ' on' : ''}`}
                disabled={togglingFeature !== null || creatingFeature}
                onClick={() => void toggleFeature('skill', skill.resource, !skill.enabled)}
              >
                <span />
              </button>
            </div>
          );
        })}
        {skillRows.length === 0 && (
          <div className="opencode-empty">
            No {scope === 'workspace' ? 'workspace' : 'global'} skills found.
          </div>
        )}
      </div>
    </div>
  );
}
