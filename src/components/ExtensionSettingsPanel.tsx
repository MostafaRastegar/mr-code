'use client';

import { useEffect, useState } from 'react';
import type { Settings } from '../lib/settings-store';
import {
  extensionSettingControl,
  extensionSettingEnumOptions,
  extensionSettingInputId,
  formatExtensionSettingValue,
  getExtensionSettingValue,
  isExtensionSettingModified,
  type ExtensionSettingEntry,
  type ExtensionSettingsSection,
} from '../lib/extension-settings';

interface ExtensionSettingsPanelProps {
  section: ExtensionSettingsSection;
  settings: Settings;
  onChange: (key: string, value: unknown) => void;
  onReset: (key: string) => void;
  onResetAll: (keys: string[]) => void;
}

function NumberEditor({
  id,
  value,
  minimum,
  maximum,
  integer,
  onChange,
}: {
  id: string;
  value: unknown;
  minimum?: number;
  maximum?: number;
  integer: boolean;
  onChange: (value: number) => void;
}) {
  const current = typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  const [draft, setDraft] = useState(current === undefined ? '' : String(current));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(current === undefined ? '' : String(current));
  }, [current, focused]);

  return (
    <input
      id={id}
      type="number"
      value={draft}
      min={minimum}
      max={maximum}
      step={integer ? 1 : 'any'}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(event) => {
        const raw = event.target.value;
        setDraft(raw);
        if (raw.trim() === '') return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        onChange(integer ? Math.trunc(parsed) : parsed);
      }}
    />
  );
}

function StringListEditor({
  id,
  value,
  onChange,
}: {
  id: string;
  value: unknown;
  onChange: (value: string[]) => void;
}) {
  const list = Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
  const signature = list.join('\n');
  const [draft, setDraft] = useState(signature);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(signature);
  }, [signature, focused]);

  return (
    <textarea
      id={id}
      className="extension-setting-textarea"
      value={draft}
      rows={Math.min(6, Math.max(2, draft.split('\n').length))}
      placeholder="One entry per line"
      spellCheck={false}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        onChange(
          next
            .split(/\r?\n/)
            .map((entry) => entry.trim())
            .filter(Boolean)
        );
      }}
    />
  );
}

function JsonValueEditor({
  id,
  value,
  onChange,
}: {
  id: string;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const serialized = JSON.stringify(value ?? null, null, 2);
  const [draft, setDraft] = useState(serialized);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(serialized);
      setError(null);
    }
  }, [serialized, focused]);

  return (
    <>
      <textarea
        id={id}
        className="extension-setting-textarea extension-setting-json"
        value={draft}
        rows={4}
        spellCheck={false}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          try {
            const parsed = JSON.parse(next);
            setError(null);
            onChange(parsed);
          } catch (parseError) {
            setError(parseError instanceof Error ? parseError.message : String(parseError));
          }
        }}
      />
      {error && <span className="extension-setting-error">{error}</span>}
    </>
  );
}

function ExtensionSettingInput({
  entry,
  value,
  onChange,
}: {
  entry: ExtensionSettingEntry;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const control = extensionSettingControl(entry.property);
  const id = extensionSettingInputId(entry.key);

  if (control === 'boolean') {
    const checked = value === true;
    return (
      <label className="extension-setting-switch" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{checked ? 'Enabled' : 'Disabled'}</span>
      </label>
    );
  }

  if (control === 'enum') {
    const options = extensionSettingEnumOptions(entry.property);
    const selectedKey = value === undefined || value === null ? '' : String(value);
    const hasOption = options.some((option) => String(option.value) === selectedKey);
    const selected = options.find((option) => String(option.value) === selectedKey);
    return (
      <>
        <select
          id={id}
          value={selectedKey}
          onChange={(event) => {
            const next = options.find((option) => String(option.value) === event.target.value);
            if (next) onChange(next.value);
          }}
        >
          {!hasOption && <option value={selectedKey}>{selectedKey || '(unset)'}</option>}
          {options.map((option, index) => (
            <option
              key={`${String(option.value)}-${index}`}
              value={String(option.value)}
              title={option.description}
            >
              {option.label}
            </option>
          ))}
        </select>
        {selected?.description && (
          <span className="extension-setting-hint">{selected.description}</span>
        )}
      </>
    );
  }

  if (control === 'number') {
    const types = Array.isArray(entry.property.type)
      ? entry.property.type
      : typeof entry.property.type === 'string'
        ? [entry.property.type]
        : [];
    return (
      <NumberEditor
        id={id}
        value={value}
        minimum={typeof entry.property.minimum === 'number' ? entry.property.minimum : undefined}
        maximum={typeof entry.property.maximum === 'number' ? entry.property.maximum : undefined}
        integer={types.includes('integer')}
        onChange={onChange}
      />
    );
  }

  if (control === 'string-array') {
    return <StringListEditor id={id} value={value} onChange={onChange} />;
  }

  if (control === 'json') {
    return <JsonValueEditor id={id} value={value} onChange={onChange} />;
  }

  const text =
    typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
  return (
    <input
      id={id}
      type="text"
      value={text}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export default function ExtensionSettingsPanel({
  section,
  settings,
  onChange,
  onReset,
  onResetAll,
}: ExtensionSettingsPanelProps) {
  const modifiedKeys = section.entries
    .filter((entry) =>
      isExtensionSettingModified(settings, entry.key, entry.defaultValue)
    )
    .map((entry) => entry.key);
  const statusLabel = section.enabled
    ? section.active
      ? 'Active'
      : 'Enabled'
    : 'Disabled';

  return (
    <div className="extension-settings-panel">
      <div className="extension-settings-header">
        <div>
          <div className="extension-settings-title-row">
            <h3>{section.title}</h3>
            <span
              className={`extension-settings-status ${
                section.enabled ? 'enabled' : 'disabled'
              }`}
            >
              {statusLabel}
            </span>
          </div>
          <p className="extension-settings-id">
            {section.id}
            {section.version ? ` · v${section.version}` : ''}
          </p>
          {section.description && (
            <p className="extension-settings-description">{section.description}</p>
          )}
        </div>
        {modifiedKeys.length > 0 && (
          <button
            type="button"
            className="reset-btn"
            onClick={() => onResetAll(modifiedKeys)}
          >
            Reset all
          </button>
        )}
      </div>

      {section.entries.length === 0 ? (
        <p className="settings-hint">
          This extension does not contribute any configurable settings.
        </p>
      ) : (
        <div className="extension-settings-list">
          {section.entries.map((entry) => {
            const value = getExtensionSettingValue(
              settings,
              entry.key,
              entry.defaultValue
            );
            const modified = isExtensionSettingModified(
              settings,
              entry.key,
              entry.defaultValue
            );
            const inputId = extensionSettingInputId(entry.key);
            return (
              <div className="extension-setting" key={entry.key}>
                <div className="extension-setting-main">
                  <div className="extension-setting-label-row">
                    <label className="extension-setting-label" htmlFor={inputId}>
                      {entry.label}
                    </label>
                    {modified && (
                      <span className="extension-setting-modified">Modified</span>
                    )}
                    {modified && (
                      <button
                        type="button"
                        className="extension-setting-reset"
                        onClick={() => onReset(entry.key)}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <code className="extension-setting-key">{entry.key}</code>
                  {entry.description && (
                    <p className="extension-setting-description">{entry.description}</p>
                  )}
                  {entry.defaultValue !== undefined && (
                    <p className="extension-setting-default">
                      Default: <code>{formatExtensionSettingValue(entry.defaultValue)}</code>
                    </p>
                  )}
                </div>
                <div className="extension-setting-control">
                  <ExtensionSettingInput
                    entry={entry}
                    value={value}
                    onChange={(next) => onChange(entry.key, next)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="settings-hint">
        Extension settings are stored in the settings JSON and apply to the extension after you
        click Save.
      </p>
    </div>
  );
}
