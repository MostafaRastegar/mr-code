'use client';

import { useEffect, useRef, useState } from 'react';
import {
  IconAdjustmentsHorizontal,
  IconArrowUp,
  IconAt,
  IconBolt,
  IconBug,
  IconChevronDown,
  IconCommand,
  IconDots,
  IconFile,
  IconFolder,
  IconHelp,
  IconListCheck,
  IconPaperclip,
  IconPlayerStop,
  IconRobot,
  IconSettings,
  IconStack2,
  IconTerminal,
  IconTerminal2,
  IconX,
} from '@tabler/icons-react';
import type { AgentModelRef, OpenCodeModel, OpenCodeSkill } from '../../lib/agent/api';
import { formatCost, formatTokenCount, type AgentTabId } from './projections';
import type { AgentProfile } from './helpers';
import type {
  ComposerAttachment,
  ComposerMentionEntry,
  ComposerSuggestion,
  ComposerTrigger,
} from './helpers';
import { getTextDirection, textLang } from '../../lib/agent/text-direction';
import { WorkspacePermissionsMenu } from './WorkspacePermissionsMenu';

interface AgentComposerProps {
  composer: string;
  setComposer: (value: string) => void;
  agentColor?: string | null;
  composerHeight: number;
  setComposerHeight: React.Dispatch<React.SetStateAction<number>>;
  sending: boolean;
  btwAsking: boolean;
  shellMode: boolean;
  setShellMode: React.Dispatch<React.SetStateAction<boolean>>;
  attachFiles: ComposerAttachment[];
  setAttachFiles: React.Dispatch<React.SetStateAction<ComposerAttachment[]>>;
  attachAgents: string[];
  setAttachAgents: React.Dispatch<React.SetStateAction<string[]>>;
  attachSkills: OpenCodeSkill[];
  setAttachSkills: React.Dispatch<React.SetStateAction<OpenCodeSkill[]>>;
  skills: OpenCodeSkill[];
  composerTrigger: ComposerTrigger | null;
  suggestionIndex: number;
  setSuggestionIndex: React.Dispatch<React.SetStateAction<number>>;
  composerSuggestions: ComposerSuggestion[];
  mentionFiles: ComposerMentionEntry[];
  modelMenuOpen: boolean;
  setModelMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  variantMenuOpen: boolean;
  setVariantMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  agentMenuOpen: boolean;
  setAgentMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  filteredModelOptions: OpenCodeModel[];
  modelSearch: string;
  setModelSearch: React.Dispatch<React.SetStateAction<string>>;
  currentModel: OpenCodeModel | undefined;
  activeModel: AgentModelRef | null;
  modelVariants: Array<{ id?: string; name?: string }>;
  activeVariant: string;
  agents: Array<{ id: string; name?: string; hidden?: boolean; mode?: string }>;
  activeProfile: AgentProfile;
  btwActive: boolean;
  activeTab: AgentTabId;
  defaultModel: OpenCodeModel | null | undefined;
  usedTokens: number;
  sessionCost: number | null;
  contextLimit: number | null;
  contextPercent: number | null;
  contextBreakdown: string;
  contextHealth: { label: string; tone: string };
  activeSessionId: string | null;
  showStopButton: boolean;
  modeLabel: string;
  onSelectTab: (tab: AgentTabId) => void;
  composerInputRef: React.RefObject<HTMLTextAreaElement | null>;
  composerRootRef: React.RefObject<HTMLDivElement | null>;
  suggestionPopupRef: React.RefObject<HTMLDivElement | null>;
  modelPickerRef: React.RefObject<HTMLDivElement | null>;
  effortPickerRef: React.RefObject<HTMLDivElement | null>;
  agentPickerRef: React.RefObject<HTMLDivElement | null>;
  onChange: (value: string, cursor: number) => void;
  onSelect: (value: string, cursor: number) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSend: () => void;
  onResizePointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizePointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizePointerEnd: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizeDoubleClick: () => void;
  onResizeKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  insertComposerTrigger: (symbol: '/' | '@') => void;
  onWorkflowCommand: (command: string) => void;
  onAddTerminalOutput: () => void;
  attachFromDialog: () => void;
  focusComposer: () => void;
  selectComposerSuggestion: (item: ComposerSuggestion) => void;
  onSelectModel: (model: OpenCodeModel, variantOverride?: string) => void;
  onSelectVariant: (variant: string) => void;
  onAgentChange: (agentId: string) => void;
  updateActiveProfile: (patch: Partial<AgentProfile>) => void;
  openOpenCodeCenter: (tab: string) => void;
  abortCurrentSession: () => void;
  compactSession: () => void;
  forkSession: () => void;
}

const COMPOSER_HEIGHT_DEFAULT = 64;
const COMPOSER_HEIGHT_MIN = 48;
const COMPOSER_HEIGHT_MAX = 320;

export function AgentComposer({
  composer,
  setComposer,
  agentColor,
  composerHeight,
  setComposerHeight,
  sending,
  btwAsking,
  shellMode,
  setShellMode,
  attachFiles,
  setAttachFiles,
  attachAgents,
  setAttachAgents,
  attachSkills,
  setAttachSkills,
  skills,
  composerTrigger,
  suggestionIndex,
  setSuggestionIndex,
  composerSuggestions,
  mentionFiles,
  modelMenuOpen,
  setModelMenuOpen,
  variantMenuOpen,
  setVariantMenuOpen,
  agentMenuOpen,
  setAgentMenuOpen,
  filteredModelOptions,
  modelSearch,
  setModelSearch,
  currentModel,
  activeModel,
  modelVariants,
  activeVariant,
  agents,
  activeProfile,
  btwActive,
  activeTab,
  defaultModel,
  usedTokens,
  sessionCost,
  contextLimit,
  contextPercent,
  contextBreakdown,
  contextHealth,
  activeSessionId,
  showStopButton,
  modeLabel,
  onSelectTab,
  composerInputRef,
  composerRootRef,
  suggestionPopupRef,
  modelPickerRef,
  effortPickerRef,
  agentPickerRef,
  onChange,
  onSelect,
  onKeyDown,
  onSend,
  onResizePointerDown,
  onResizePointerMove,
  onResizePointerEnd,
  onResizeDoubleClick,
  onResizeKeyDown,
  insertComposerTrigger,
  onWorkflowCommand,
  onAddTerminalOutput,
  attachFromDialog,
  focusComposer,
  selectComposerSuggestion,
  onSelectModel,
  onSelectVariant,
  onAgentChange,
  updateActiveProfile,
  openOpenCodeCenter,
  abortCurrentSession,
  compactSession,
  forkSession,
}: AgentComposerProps) {
  const activeSuggestionIndex =
    composerSuggestions.length > 0 ? Math.min(suggestionIndex, composerSuggestions.length - 1) : 0;
  const modelLabel =
    currentModel?.name ??
    (activeModel ? activeModel.id : defaultModel?.name ?? 'Model');

  const toolsRef = useRef<HTMLDivElement | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const [compactTools, setCompactTools] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);

  const toolActions: Array<{
    id: string;
    label: string;
    title: string;
    icon: React.ReactNode;
    onClick: () => void;
    disabled?: boolean;
    active?: boolean;
  }> = [
    {
      id: 'commands',
      label: 'Commands',
      title: 'Commands (/)',
      icon: <IconCommand size={15} />,
      onClick: () => insertComposerTrigger('/'),
      disabled: shellMode && !btwActive,
    },
    {
      id: 'attach',
      label: 'Attach files',
      title: btwActive ? 'Attachments are disabled in Ask mode' : 'Attach files from disk',
      icon: <IconPaperclip size={15} />,
      onClick: () => void attachFromDialog(),
      disabled: shellMode || btwActive,
    },
    {
      id: 'mention',
      label: 'Mention',
      title: btwActive ? 'Mentions are disabled in Ask mode' : 'Mention file, folder, skill or agent (@)',
      icon: <IconAt size={15} />,
      onClick: () => insertComposerTrigger('@'),
      disabled: shellMode || btwActive,
    },
    {
      id: 'shell',
      label: 'Shell mode',
      title: btwActive ? 'Shell mode is disabled in Ask mode' : 'Shell mode',
      icon: <IconTerminal size={15} />,
      onClick: () => setShellMode((active) => !active),
      disabled: btwActive,
      active: shellMode && !btwActive,
    },
    {
      id: 'terminal-output',
      label: 'Reference terminal',
      title: btwActive
        ? 'Terminal references are disabled in Ask mode'
        : 'Attach a live terminal reference to the prompt (@terminal)',
      icon: <IconTerminal2 size={15} />,
      onClick: () => onAddTerminalOutput(),
      disabled: shellMode || btwActive,
    },
    {
      id: 'center',
      label: 'OpenCode Center',
      title: 'OpenCode Center',
      icon: <IconSettings size={15} />,
      onClick: () => openOpenCodeCenter('commands'),
    },
    {
      id: 'help',
      label: 'Help & quick guide',
      title: 'Help & quick guide',
      icon: <IconHelp size={15} />,
      onClick: () => onSelectTab('help'),
    },
    {
      id: 'mrc-debug',
      label: 'Debug with Agent',
      title: 'Debug with Agent (/mrc-debug)',
      icon: <IconBug size={15} />,
      onClick: () => onWorkflowCommand('mrc-debug'),
    },
    {
      id: 'mrc-deep-plan',
      label: 'Deep Plan',
      title: 'Deep Plan (/mrc-deep-plan)',
      icon: <IconListCheck size={15} />,
      onClick: () => onWorkflowCommand('mrc-deep-plan'),
    },
  ];

  const requiredToolsWidth = 26 + toolActions.length * 28;

  useEffect(() => {
    const node = toolsRef.current;
    if (!node) return;
    const update = () => setCompactTools(node.clientWidth < requiredToolsWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [requiredToolsWidth]);

  useEffect(() => {
    if (!compactTools) setToolsMenuOpen(false);
  }, [compactTools]);

  useEffect(() => {
    if (!toolsMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!toolsMenuRef.current?.contains(target)) setToolsMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setToolsMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [toolsMenuOpen]);

  return (
    <div
      ref={composerRootRef}
      className={`agent-composer forge-composer${agentColor ? ' has-agent-color' : ''}`}
      style={agentColor ? ({ '--agent-accent': agentColor } as React.CSSProperties) : undefined}
    >
      <div
        className="forge-composer-resize-handle"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize prompt box"
        aria-valuemin={COMPOSER_HEIGHT_MIN}
        aria-valuemax={COMPOSER_HEIGHT_MAX}
        aria-valuenow={composerHeight}
        tabIndex={0}
        title="Drag to resize"
        onPointerDown={onResizePointerDown}
        onPointerMove={onResizePointerMove}
        onPointerUp={onResizePointerEnd}
        onPointerCancel={onResizePointerEnd}
        onDoubleClick={onResizeDoubleClick}
        onKeyDown={onResizeKeyDown}
      />
      {composerTrigger && !shellMode && (
        <div
          ref={suggestionPopupRef}
          className="agent-popover agent-composer-popover forge-composer-suggestions"
        >
          <div className="agent-command-list">
            {composerSuggestions.length === 0 && (
              <div className="agent-popover-empty">
                {composerTrigger.kind === 'command'
                  ? 'No commands found'
                  : 'No matches yet. Keep typing to search files, folders, skills and agents.'}
              </div>
            )}
            {composerSuggestions.map((item, index) => (
              <div key={item.key} className="forge-suggestion-row">
                {(index === 0 || composerSuggestions[index - 1]?.group !== item.group) && (
                  <div className="agent-command-section">{item.group}</div>
                )}
                <button
                  type="button"
                  className={`agent-command-item${index === activeSuggestionIndex ? ' active' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setSuggestionIndex(index)}
                  onClick={() => selectComposerSuggestion(item)}
                >
                  <span>
                    <strong>{item.label}</strong>
                    {item.description && <small>{item.description}</small>}
                  </span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="forge-composer-top">
        <div className="forge-composer-top-right">
          <button
            className="forge-compact-btn"
            title={btwActive ? 'Compacting is disabled in Ask mode' : 'Compact session'}
            onClick={() => void compactSession()}
            disabled={btwActive}
          >
            Compact
          </button>
          <button
            type="button"
            className="forge-context-counter"
            onClick={() => onSelectTab('context')}
            title={contextBreakdown}
          >
            <IconStack2 size={13} />
            <span>
              {formatTokenCount(usedTokens)} /{' '}
              {contextLimit ? formatTokenCount(contextLimit) : '—'}
              {sessionCost !== null && (
                <span className="forge-context-cost"> · {formatCost(sessionCost)}</span>
              )}
            </span>
          </button>
        </div>
      </div>

      <div className={`forge-composer-box${btwActive ? ' btw-isolated' : ''}`}>
        {(attachFiles.length > 0 || attachAgents.length > 0 || attachSkills.length > 0) && (
          <div className="agent-attachment-list composer">
            {attachFiles.map((file) => (
              <span className="agent-attachment-chip" key={file.uri}>
                {file.directory ? <IconFolder size={12} /> : <IconFile size={12} />} {file.name}
                <button
                  type="button"
                  title="Remove attachment"
                  onClick={() =>
                    setAttachFiles((current) =>
                      current.filter((item) => item.uri !== file.uri)
                    )
                  }
                >
                  <IconX size={10} />
                </button>
              </span>
            ))}
            {attachAgents.map((name) => (
              <span className="agent-attachment-chip" key={`agent-${name}`}>
                <IconRobot size={12} /> {name}
                <button
                  type="button"
                  title="Remove agent"
                  onClick={() =>
                    setAttachAgents((current) => current.filter((item) => item !== name))
                  }
                >
                  <IconX size={10} />
                </button>
              </span>
            ))}
            {attachSkills.map((skill) => (
              <span className="agent-attachment-chip" key={`skill-${skill.id ?? skill.name}`}>
                {skill.name}
                <button
                  type="button"
                  title="Remove skill"
                  onClick={() =>
                    setAttachSkills((current) =>
                      current.filter(
                        (item) => (item.id ?? item.name) !== (skill.id ?? skill.name)
                      )
                    )
                  }
                >
                  <IconX size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={composerInputRef}
          value={composer}
          onChange={(event) => {
            const value = event.target.value;
            setComposer(value);
            onChange(value, event.target.selectionStart ?? value.length);
          }}
          onSelect={(event) =>
            onSelect(
              event.currentTarget.value,
              event.currentTarget.selectionStart ?? event.currentTarget.value.length
            )
          }
          onKeyDown={onKeyDown}
          placeholder={
            btwActive
              ? 'Ask a quick side question from this session… (Ask isolated mode)'
              : shellMode
                ? 'Run a shell command in the workspace…'
                : 'Ask MRC to build, debug, refactor... (type / for commands, @ to mention)'
          }
          rows={2}
          style={{ height: `${composerHeight}px` }}
          disabled={sending || btwAsking}
          aria-label={btwActive ? 'Ask side question' : 'Agent prompt'}
          dir={shellMode && !btwActive ? 'ltr' : composer.trim() ? getTextDirection(composer) : 'auto'}
          lang={shellMode && !btwActive ? 'en' : textLang(composer)}
        />
        <div className="forge-composer-row">
          <div ref={toolsRef} className="forge-composer-tools">
            <WorkspacePermissionsMenu />
            {compactTools ? (
              <div ref={toolsMenuRef} className="forge-tool-overflow">
                <button
                  type="button"
                  className={`forge-tool-btn${toolsMenuOpen ? ' active' : ''}`}
                  title="More tools"
                  aria-label="More tools"
                  aria-haspopup="menu"
                  aria-expanded={toolsMenuOpen}
                  onClick={() => setToolsMenuOpen((open) => !open)}
                >
                  <IconDots size={15} />
                </button>
                {toolsMenuOpen && (
                  <div className="agent-popover forge-tool-popover" role="menu">
                    {toolActions.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        role="menuitem"
                        className={`agent-menu-item forge-menu-row${action.active ? ' active' : ''}`}
                        title={action.title}
                        disabled={action.disabled}
                        onClick={() => {
                          setToolsMenuOpen(false);
                          action.onClick();
                        }}
                      >
                        {action.icon}
                        <span>{action.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              toolActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  className={`forge-tool-btn${action.active ? ' active' : ''}`}
                  title={action.title}
                  aria-label={action.title}
                  disabled={action.disabled}
                  onClick={action.onClick}
                >
                  {action.icon}
                </button>
              ))
            )}
            <span className="forge-composer-hint">
              {btwActive
                ? 'Enter to ask · Isolated Ask chat'
                : shellMode
                  ? 'Enter to run · Shell mode'
                  : 'Enter to send · Shift + Enter for newline'}
            </span>
          </div>
          <div className="forge-composer-submit">
            {showStopButton && (
              <button
                className="forge-send-btn stop"
                onClick={() => void abortCurrentSession()}
                title="Stop agent"
                aria-label="Stop agent"
              >
                <IconPlayerStop size={15} />
              </button>
            )}
            {(!showStopButton || composer.trim().length > 0 || shellMode) && (
              <button
                className={`forge-send-btn${showStopButton ? ' queue' : ''}`}
                onClick={() => void onSend()}
                disabled={sending || (btwActive && btwAsking) || !composer.trim()}
                title={
                  btwActive
                    ? 'Ask side question'
                    : shellMode
                      ? 'Run shell command'
                      : showStopButton
                        ? 'Queue message'
                        : 'Send message'
                }
                aria-label={
                  btwActive
                    ? 'Ask side question'
                    : shellMode
                      ? 'Run shell command'
                      : showStopButton
                        ? 'Queue message'
                        : 'Send message'
                }
              >
                {shellMode && !btwActive ? (
                  <IconTerminal size={15} />
                ) : (
                  <IconArrowUp size={15} />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="forge-composer-footer">
        <div className="forge-composer-footer-left">
          <div ref={modelPickerRef} className="forge-model-picker agent-picker">
            <button
              className="forge-model-btn"
              onClick={() => setModelMenuOpen((open) => !open)}
              disabled={btwActive}
              aria-expanded={modelMenuOpen}
              title={btwActive ? 'Model changes are disabled in Ask mode' : 'Model for this session'}
            >
              <span className="agent-picker-value">{modelLabel}</span>
              <IconChevronDown size={13} />
            </button>
            {modelMenuOpen && (
              <div className="agent-popover agent-small-popover agent-model-popover">
                <input
                  className="agent-popover-input"
                  autoFocus
                  value={modelSearch}
                  onChange={(event) => setModelSearch(event.target.value)}
                  placeholder="Search models or providers…"
                  aria-label="Search models"
                />
                {filteredModelOptions.length === 0 && (
                  <div className="agent-popover-empty">
                    {modelSearch.trim()
                      ? 'No matching models'
                      : 'No models loaded yet. Models appear once OpenCode finishes loading providers.'}
                  </div>
                )}
                {filteredModelOptions.map((model) => {
                  const providerId =
                    model.providerID ??
                    (model.id.includes('/') ? model.id.split('/')[0] : '');
                  const modelId = model.modelID ?? model.id;
                  const selected =
                    activeModel?.providerID === providerId && activeModel?.id === modelId;
                  return (
                    <button
                      key={`${providerId}:${modelId}`}
                      className={`agent-menu-item${selected ? ' active' : ''}`}
                      onClick={() => void onSelectModel(model)}
                    >
                      <span>{model.name ?? modelId}</span>
                      <small>{providerId}</small>
                    </button>
                  );
                })}
                <button
                  className="agent-menu-item center-link"
                  onClick={() => {
                    setModelMenuOpen(false);
                    openOpenCodeCenter('models');
                  }}
                >
                  <span>Manage models…</span>
                </button>
              </div>
            )}
          </div>
          {modelVariants.length > 0 && (
            <div ref={effortPickerRef} className="agent-picker forge-effort-picker">
              <button
                className="forge-effort-btn"
                onClick={() => setVariantMenuOpen((open) => !open)}
                disabled={btwActive}
                aria-expanded={variantMenuOpen}
                title={btwActive ? 'Effort changes are disabled in Ask mode' : 'Reasoning effort'}
              >
                <IconBolt size={12} />
                <span>{activeVariant || 'default'}</span>
                <IconChevronDown size={11} />
              </button>
              {variantMenuOpen && (
                <div className="agent-popover agent-small-popover forge-effort-popover">
                  {modelVariants.map((variant) => {
                    const value = variant.id ?? variant.name ?? '';
                    if (!value) return null;
                    return (
                      <button
                        key={value}
                        className={`agent-menu-item${value === activeVariant ? ' active' : ''}`}
                        onClick={() => void onSelectVariant(value)}
                      >
                        <span>{variant.name ?? variant.id ?? value}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="forge-composer-footer-right">
          <div ref={agentPickerRef} className="agent-picker agent-agent-picker forge-mode-picker">
            <button
              className="forge-mode-btn"
              onClick={() => setAgentMenuOpen((open) => !open)}
              aria-expanded={agentMenuOpen}
              title={
                btwActive
                  ? 'Ask agent for this session (Tab / Shift+Tab)'
                  : 'Agent mode for this session (Tab / Shift+Tab)'
              }
            >
              <IconAdjustmentsHorizontal size={13} />
              <span className="forge-mode-label">{modeLabel}</span>
              <IconChevronDown size={12} />
            </button>
            {agentMenuOpen && (
              <div className="agent-popover agent-small-popover forge-mode-popover">
                {(agents.length > 0
                  ? agents
                      .filter((agent) => !agent.hidden)
                      .sort(
                        (a, b) =>
                          (a.mode === 'primary' ? 0 : 1) - (b.mode === 'primary' ? 0 : 1)
                      )
                  : [{ id: 'build', name: 'Build' }]
                ).map((agent) => (
                  <button
                    key={agent.id}
                    className={`agent-menu-item${agent.id === activeProfile.agent ? ' active' : ''}`}
                    onClick={() => {
                      void onAgentChange(agent.id);
                      setAgentMenuOpen(false);
                    }}
                  >
                    <span>{agent.name ?? agent.id}</span>
                    {agent.mode && <small>{agent.mode}</small>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
