import {
  IconAlertTriangle,
  IconCheck,
  IconKey,
  IconPlug,
  IconRefresh,
  IconSettings,
  IconTrash,
} from '@tabler/icons-react';
import {
  agentApi,
} from '../../lib/agent/api';
import {
  createSession,
  ensureAgent,
  refreshCatalogs,
  runVisualCommand,
  setSelectedAgent,
  setSelectedModel,
  startAgent,
  stopAgent,
} from '../../lib/agent/controller';
import { request } from '../../vscode';
import {
  asArray,
  asRecord,
  mcpConfigSummary,
  mcpStatusDetails,
  mcpStatusLabel,
  methodType,
  pluginNameFromResource,
  pluginResource,
  pluginSourceSummary,
  pluginStatus,
  safeParseConfig,
  statusTone,
  textValue,
} from './helpers';
import type { AgentCenterModel } from './useAgentCenterData';

export function CommandsPanel({ center }: { center: AgentCenterModel }) {
  const { runCommand, filteredCommands, commands, commandName, setCommandName, commandArgs, setCommandArgs, search, setSearch } = center;
  return (
            <div className="opencode-section">
              <input
                className="opencode-input"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search commands…"
              />
              {filteredCommands.length === 0 && (
                <div className="opencode-empty">
                  No custom commands found. Add markdown command files to your OpenCode config.
                </div>
              )}
              <div className="opencode-list">
                {filteredCommands.map((command) => (
                  <div className="opencode-row" key={command.name}>
                    <div className="opencode-row-main">
                      <strong>/{command.name}</strong>
                      {command.description && <p>{command.description}</p>}
                    </div>
                    <button
                      className="opencode-btn"
                      onClick={() => {
                        setCommandName(command.name === commandName ? null : command.name);
                        setCommandArgs('');
                      }}
                    >
                      Run
                    </button>
                    {commandName === command.name && (
                      <div className="opencode-inline-form">
                        <input
                          className="opencode-input"
                          autoFocus
                          value={commandArgs}
                          onChange={(event) => setCommandArgs(event.target.value)}
                          placeholder="Arguments"
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              void runCommand(command.name, commandArgs);
                            }
                          }}
                        />
                        <button
                          className="opencode-btn primary"
                          onClick={() => void runCommand(command.name, commandArgs)}
                        >
                          Execute
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
  );
}
