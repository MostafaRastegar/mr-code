import { useEffect, useMemo, useRef, useState } from 'react';
import { IconBolt, IconChevronDown, IconRobot } from '@tabler/icons-react';
import type { AgentModelRef, OpenCodeModel } from '../../lib/agent/api';
import {
  resolveAgentModelForAgent,
  resolvePrimaryAgentPool,
} from '../agent/agentProfiles';
import type { AgentCenterModel } from './useAgentCenterData';

function modelProviderId(model: OpenCodeModel): string {
  return (
    model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '')
  );
}

function modelRefId(model: OpenCodeModel): string {
  return model.modelID ?? model.id;
}

function modelKey(providerID: string, id: string): string {
  return `${providerID}::${id}`;
}

function modelMatches(model: OpenCodeModel, ref: AgentModelRef): boolean {
  return (
    modelProviderId(model) === ref.providerID &&
    (model.modelID === ref.id || model.id === ref.id)
  );
}

function findModel(models: OpenCodeModel[], ref: AgentModelRef | null): OpenCodeModel | undefined {
  if (!ref) return undefined;
  return models.find((model) => modelMatches(model, ref));
}

export function ProfilesPanel({ center }: { center: AgentCenterModel }) {
  const {
    agents,
    models,
    defaultModel,
    isolateAgentProfiles,
    agentProfiles,
    agentProfilePending,
    updateAgentProfiles,
  } = center;

  const pool = useMemo(() => resolvePrimaryAgentPool(agents), [agents]);
  const [selectedAgentId, setSelectedAgentId] = useState('build');

  useEffect(() => {
    if (pool.some((agent) => agent.id === selectedAgentId)) return;
    setSelectedAgentId(pool[0]?.id ?? 'build');
  }, [pool, selectedAgentId]);

  const selectedAgent =
    pool.find((agent) => agent.id === selectedAgentId) ?? pool[0];
  const agentId = selectedAgent?.id ?? 'build';
  const activeProfile = agentProfiles[agentId] ?? null;
  const defaultRef = resolveAgentModelForAgent({
    agentId,
    profiles: {},
    agents,
    defaultModel,
  });
  const activeRef = activeProfile ?? defaultRef;

  const modelOptions = useMemo(() => {
    const list = [...models];
    if (
      defaultModel &&
      !findModel(list, {
        providerID: modelProviderId(defaultModel),
        id: modelRefId(defaultModel),
      })
    ) {
      list.unshift(defaultModel);
    }
    if (activeRef && !findModel(list, activeRef)) {
      list.unshift({
        id: activeRef.id,
        modelID: activeRef.id,
        providerID: activeRef.providerID,
        name: activeRef.id,
      });
    }
    return list;
  }, [models, defaultModel, activeRef?.providerID, activeRef?.id]);

  const activeModel = findModel(modelOptions, activeRef);
  const activeModelValue =
    activeProfile && activeModel
      ? modelKey(modelProviderId(activeModel), modelRefId(activeModel))
      : '';
  const activeVariant = activeProfile?.variant ?? '';
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const modelPickerRef = useRef<HTMLDivElement>(null);
  const filteredModelOptions = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return modelOptions;
    return modelOptions.filter((model) => {
      const providerID = modelProviderId(model);
      const id = modelRefId(model);
      const label = `${model.name ?? ''} ${id} ${providerID}`.toLowerCase();
      return label.includes(query);
    });
  }, [modelOptions, modelSearch]);
  const modelButtonLabel =
    activeProfile && activeModel
      ? `${activeModel.name ?? modelRefId(activeModel)} · ${modelProviderId(activeModel) || 'provider'}`
      : `Agent default${
          defaultRef ? ` (${findModel(modelOptions, defaultRef)?.name ?? defaultRef.id})` : ''
        }`;
  const variantOptions = useMemo(() => {
    const options = (activeModel?.variants ?? [])
      .map((variant) => ({
        value: variant.id ?? variant.name ?? '',
        label: variant.name ?? variant.id ?? '',
      }))
      .filter((variant) => variant.value);
    if (activeVariant && !options.some((variant) => variant.value === activeVariant)) {
      options.push({ value: activeVariant, label: activeVariant });
    }
    return options;
  }, [activeModel, activeVariant]);

  async function saveProfile(profile: AgentModelRef | null) {
    await updateAgentProfiles({ profiles: { [agentId]: profile } });
  }

  useEffect(() => {
    if (!modelMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!modelPickerRef.current?.contains(event.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModelMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [modelMenuOpen]);

  function handleModelChange(value: string) {
    setModelMenuOpen(false);
    setModelSearch('');
    if (!value) {
      void saveProfile(null);
      return;
    }
    const model = modelOptions.find(
      (item) => modelKey(modelProviderId(item), modelRefId(item)) === value
    );
    if (!model) return;
    const providerID = modelProviderId(model);
    const id = modelRefId(model);
    if (!providerID || !id) return;
    const variantIds = (model.variants ?? [])
      .map((variant) => variant.id ?? variant.name)
      .filter((entry): entry is string => Boolean(entry));
    const currentVariant = activeProfile?.variant;
    const variant =
      currentVariant && variantIds.includes(currentVariant)
        ? currentVariant
        : variantIds[0];
    void saveProfile({
      providerID,
      id,
      ...(variant ? { variant } : {}),
    });
  }

  function handleEffortChange(value: string) {
    const base = activeProfile ?? defaultRef;
    if (!base) return;
    if (!value && !activeProfile) return;
    void saveProfile({
      providerID: base.providerID,
      id: base.id,
      ...(value ? { variant: value } : {}),
    });
  }

  const pending = agentProfilePending !== null;

  return (
    <div className="opencode-section">
      <div>
        <h4>Agent profiles</h4>
        <p className="opencode-note">
          Give each primary agent its own model and reasoning effort. Pickers use live OpenCode
          agents, models and variants.
        </p>
      </div>

      <div className={`opencode-profile-toggle${isolateAgentProfiles ? ' active' : ''}`}>
        <div className="opencode-row-main">
          <strong>Isolate model &amp; effort per agent</strong>
          <span>Switching agents with Tab / Shift+Tab restores that agent&apos;s profile.</span>
        </div>
        <span
          className={`opencode-state-badge state-${isolateAgentProfiles ? 'on' : 'off'}`}
        >
          {isolateAgentProfiles ? 'On' : 'Off'}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={isolateAgentProfiles}
          aria-label={`${isolateAgentProfiles ? 'Disable' : 'Enable'} per-agent profile isolation`}
          className={`opencode-switch${isolateAgentProfiles ? ' on' : ''}`}
          disabled={pending}
          onClick={() =>
            void updateAgentProfiles({ enabled: !isolateAgentProfiles })
          }
        >
          <span />
        </button>
      </div>

      <div className="opencode-profile-editor">
        <label className="opencode-profile-field">
          <span>
            <IconRobot size={12} /> Agent
          </span>
          <div className="opencode-profile-select-wrap">
            <select
              className="opencode-profile-select"
              value={agentId}
              onChange={(event) => setSelectedAgentId(event.target.value)}
              aria-label="Agent"
            >
              {pool.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name && agent.name !== agent.id
                    ? `${agent.name} (${agent.id})`
                    : agent.id}{' '}
                  · {agent.mode ?? 'agent'}
                </option>
              ))}
            </select>
            <IconChevronDown size={13} />
          </div>
        </label>

        <div className="opencode-profile-field">
          <span>Model</span>
          <div ref={modelPickerRef} className="opencode-profile-select-wrap">
            <button
              type="button"
              className="opencode-profile-select opencode-profile-select-button"
              disabled={pending || modelOptions.length === 0}
              aria-haspopup="listbox"
              aria-expanded={modelMenuOpen}
              aria-label="Model"
              title={modelButtonLabel}
              onClick={() => {
                setModelSearch('');
                setModelMenuOpen((open) => !open);
              }}
            >
              {modelButtonLabel}
            </button>
            <IconChevronDown size={13} />
            {modelMenuOpen && (
              <div className="opencode-profile-menu" role="listbox" aria-label="Models">
                <input
                  className="opencode-input opencode-profile-search"
                  autoFocus
                  value={modelSearch}
                  onChange={(event) => setModelSearch(event.target.value)}
                  placeholder="Search models or providers…"
                  aria-label="Search models"
                />
                <button
                  type="button"
                  role="option"
                  aria-selected={!activeProfile}
                  className={`opencode-profile-option${!activeProfile ? ' active' : ''}`}
                  onClick={() => handleModelChange('')}
                >
                  <span>{`Agent default${
                    defaultRef
                      ? ` (${findModel(modelOptions, defaultRef)?.name ?? defaultRef.id})`
                      : ''
                  }`}</span>
                </button>
                {filteredModelOptions.map((model) => {
                  const providerID = modelProviderId(model);
                  const id = modelRefId(model);
                  const value = modelKey(providerID, id);
                  const selected = activeModelValue !== '' && activeModelValue === value;
                  return (
                    <button
                      key={`${providerID}:${id}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`opencode-profile-option${selected ? ' active' : ''}`}
                      onClick={() => handleModelChange(value)}
                    >
                      <span>{model.name ?? id}</span>
                      <small>{providerID || 'provider'}</small>
                    </button>
                  );
                })}
                {filteredModelOptions.length === 0 && (
                  <div className="opencode-profile-menu-empty">No matching models</div>
                )}
              </div>
            )}
          </div>
        </div>

        <label className="opencode-profile-field">
          <span>
            <IconBolt size={12} /> Effort
          </span>
          <div className="opencode-profile-select-wrap">
            <select
              className="opencode-profile-select"
              value={activeVariant}
              disabled={pending || variantOptions.length === 0}
              onChange={(event) => handleEffortChange(event.target.value)}
              aria-label="Reasoning effort"
            >
              <option value="">Model default</option>
              {variantOptions.map((variant) => (
                <option key={variant.value} value={variant.value}>
                  {variant.label}
                </option>
              ))}
            </select>
            <IconChevronDown size={13} />
          </div>
        </label>

        <button
          type="button"
          className="opencode-btn opencode-profile-reset"
          disabled={pending || !activeProfile}
          onClick={() => void saveProfile(null)}
          title="Use the agent default model and effort"
        >
          Use default
        </button>
      </div>

      {agentProfilePending && (
        <p className="opencode-note">Saving {agentProfilePending === 'enabled' ? 'setting' : 'profile'}…</p>
      )}

      {pool.length === 0 ? (
        <div className="opencode-empty">No primary agents available yet.</div>
      ) : (
        <div className="opencode-profile-list">
          {pool.map((agent) => {
            const profile = agentProfiles[agent.id];
            const fallback = resolveAgentModelForAgent({
              agentId: agent.id,
              profiles: {},
              agents,
              defaultModel,
            });
            const ref = profile ?? fallback;
            const model = findModel(modelOptions, ref);
            const label = model?.name ?? ref?.id ?? 'Default model';
            return (
              <button
                type="button"
                key={agent.id}
                className={`opencode-profile-item${agent.id === agentId ? ' active' : ''}`}
                onClick={() => setSelectedAgentId(agent.id)}
              >
                <div className="opencode-profile-item-main">
                  <strong>{agent.name ?? agent.id}</strong>
                  <span>
                    {agent.id} · {agent.mode ?? 'agent'}
                  </span>
                </div>
                <div className="opencode-profile-item-value">
                  <span>{profile ? label : `Default · ${label}`}</span>
                  {profile?.variant && (
                    <em>
                      <IconBolt size={11} /> {profile.variant}
                    </em>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
