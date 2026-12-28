'use client';

import { useEffect, useMemo, useState } from 'react';
import { IconAlertTriangle } from '@tabler/icons-react';
import { cancelAgentForm, replyAgentForm } from '../../lib/agent/controller';
import { AgentForm, AgentFormField } from '../../lib/agent/api';
import { getTextDirection, textLang } from '../../lib/agent/text-direction';
import { useStoreValue } from '../../lib/hooks';
import { toastStore } from '../../lib/error-handler';

interface FormModalProps {
  form: AgentForm;
  onClose: () => void;
}

function optionsFor(field: AgentFormField): Array<{ value: string; label: string }> {
  return (field.options ?? []).map((option, index) => {
    const record = option as Record<string, unknown>;
    const value =
      typeof record.value === 'string'
        ? record.value
        : typeof record.id === 'string'
          ? record.id
          : String(index);
    const label =
      typeof record.label === 'string'
        ? record.label
        : typeof record.title === 'string'
          ? record.title
          : value;
    return { value, label };
  });
}

export function FormModal({ form, onClose }: FormModalProps) {
  const fields = form.fields ?? [];
  const visibleFields = fields.filter((field) => !field.hidden);
  const initialValues = useMemo(() => {
    const values: Record<string, unknown> = {};
    for (const field of fields) {
      if (field.default !== undefined) {
        values[field.key] = field.default;
      } else if (field.type === 'boolean') {
        values[field.key] = false;
      } else if (field.type === 'multiselect') {
        values[field.key] = [];
      } else {
        values[field.key] = '';
      }
    }
    return values;
  }, [fields]);
  const titleText = form.title ?? '';
  const titleDirection = getTextDirection(titleText);
  const [values, setValues] = useState<Record<string, unknown>>(initialValues);
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setValues(initialValues);
    setCustomValues({});
  }, [initialValues]);

  function setValue(key: string, value: unknown) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function setCustomValue(key: string, value: string) {
    setCustomValues((current) => ({ ...current, [key]: value }));
  }

  function addCustomMultiValue(field: AgentFormField) {
    const text = (customValues[field.key] ?? '').trim();
    if (!text) return;
    const selected = Array.isArray(values[field.key]) ? (values[field.key] as string[]) : [];
    if (!selected.includes(text)) setValue(field.key, [...selected, text]);
    setCustomValue(field.key, '');
  }

  async function submit() {
    setError(null);
    const answer: Record<string, unknown> = {};
    for (const field of visibleFields) {
      const raw = values[field.key];
      const options = optionsFor(field);
      const customText = (customValues[field.key] ?? '').trim();
      let resolved: unknown;
      if (field.type === 'number' || field.type === 'integer') {
        if (raw === '' || raw === undefined || raw === null) {
          resolved = undefined;
        } else {
          const parsed = Number(raw);
          resolved = field.type === 'integer' ? Math.trunc(parsed) : parsed;
        }
      } else if (field.type === 'boolean') {
        resolved = Boolean(raw);
      } else if (field.type === 'multiselect') {
        const selected = Array.isArray(raw) ? raw.map((item) => String(item)) : [];
        resolved =
          customText && !selected.includes(customText)
            ? [...selected, customText]
            : selected;
      } else if (field.type === 'external') {
        resolved = typeof raw === 'string' ? raw : String(raw ?? '');
      } else if (options.length > 0 && field.custom) {
        resolved = customText || (typeof raw === 'string' ? raw : String(raw ?? ''));
      } else {
        resolved = typeof raw === 'string' ? raw : String(raw ?? '');
      }
      if (field.required) {
        const missing =
          resolved === undefined ||
          resolved === '' ||
          (Array.isArray(resolved) && resolved.length === 0);
        if (missing) {
          setError(`${field.title ?? field.key} is required`);
          return;
        }
      }
      if (resolved === undefined) continue;
      answer[field.key] = resolved;
    }
    setBusy(true);
    await replyAgentForm(form, answer);
    setBusy(false);
    onClose();
  }

  async function cancel() {
    setBusy(true);
    await cancelAgentForm(form, 'Cancelled by user');
    setBusy(false);
    onClose();
  }

  return (
    <div className="agent-form-overlay">
      <div
        className="agent-form-modal"
        role="dialog"
        aria-modal="true"
        aria-label={form.title ?? 'Form'}
        dir={titleDirection}
      >
        <div className="agent-form-header">
          <h3 dir={titleDirection} lang={textLang(titleText)}>
            {form.title ?? 'OpenCode needs input'}
          </h3>
        </div>
        <div className="agent-form-body">
          {error && (
            <div className="agent-error-banner">
              <IconAlertTriangle size={14} />
              <span dir={getTextDirection(error)} lang={textLang(error)}>{error}</span>
            </div>
          )}
          {visibleFields.length === 0 && (
            <p className="agent-muted" dir="ltr">This form has no fields.</p>
          )}
          {visibleFields.map((field) => {
            const value = values[field.key];
            const options = optionsFor(field);
            const customValue = customValues[field.key] ?? '';
            const selectedValues = Array.isArray(value) ? (value as string[]) : [];
            const labelText = field.title ?? field.key;
            return (
              <div className="agent-form-field" key={field.key}>
                <label>
                  <span
                    className="agent-form-label"
                    dir={getTextDirection(labelText)}
                    lang={textLang(labelText)}
                  >
                    {labelText}
                    {field.required ? ' *' : ''}
                  </span>
                  {field.description && (
                    <span
                      className="agent-form-description"
                      dir={getTextDirection(field.description)}
                      lang={textLang(field.description)}
                    >
                      {field.description}
                    </span>
                  )}
                  {field.type === 'boolean' ? (
                    <label className="agent-checkbox-label">
                      <input
                        type="checkbox"
                        checked={Boolean(value)}
                        onChange={(event) => setValue(field.key, event.target.checked)}
                      />
                      <span dir={getTextDirection(labelText)} lang={textLang(labelText)}>
                        {labelText}
                      </span>
                    </label>
                  ) : field.type === 'multiselect' ? (
                    <>
                      <div className="agent-form-options">
                        {options.map((option) => (
                          <label className="agent-checkbox-label" key={option.value}>
                            <input
                              type="checkbox"
                              checked={selectedValues.includes(option.value)}
                              onChange={(event) =>
                                setValue(
                                  field.key,
                                  event.target.checked
                                    ? [...selectedValues, option.value]
                                    : selectedValues.filter((item) => item !== option.value)
                                )
                              }
                            />
                            <span dir={getTextDirection(option.label)} lang={textLang(option.label)}>
                              {option.label}
                            </span>
                          </label>
                        ))}
                        {field.custom &&
                          selectedValues
                            .filter((item) => !options.some((option) => option.value === item))
                            .map((item) => (
                              <label className="agent-checkbox-label" key={`custom-${item}`}>
                                <input
                                  type="checkbox"
                                  checked
                                  onChange={() =>
                                    setValue(
                                      field.key,
                                      selectedValues.filter((entry) => entry !== item)
                                    )
                                  }
                                />
                                <span dir={getTextDirection(item)} lang={textLang(item)}>
                                  {item}
                                </span>
                              </label>
                            ))}
                      </div>
                      {field.custom && (
                        <div className="agent-form-custom-row">
                          <input
                            type="text"
                            dir="auto"
                            value={customValue}
                            placeholder="Add a custom answer…"
                            onChange={(event) => setCustomValue(field.key, event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                addCustomMultiValue(field);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="agent-btn secondary small"
                            disabled={!customValue.trim()}
                            onClick={() => addCustomMultiValue(field)}
                          >
                            Add
                          </button>
                        </div>
                      )}
                    </>
                  ) : field.type === 'external' ? (
                    <div className="agent-form-external">
                      {field.url && (
                        <a href={field.url} target="_blank" rel="noreferrer">
                          {field.url}
                        </a>
                      )}
                      <input
                        type="text"
                        dir="auto"
                        value={typeof value === 'string' ? value : ''}
                        placeholder={field.placeholder}
                        onChange={(event) => setValue(field.key, event.target.value)}
                      />
                    </div>
                  ) : options.length > 0 ? (
                    <>
                      <select
                        value={typeof value === 'string' ? value : ''}
                        onChange={(event) => {
                          setValue(field.key, event.target.value);
                          if (field.custom) setCustomValue(field.key, '');
                        }}
                      >
                        <option value="">Select…</option>
                        {options.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      {field.custom && (
                        <div className="agent-form-custom-row">
                          <input
                            type="text"
                            dir="auto"
                            value={customValue}
                            placeholder="Or type a custom answer…"
                            onChange={(event) => setCustomValue(field.key, event.target.value)}
                          />
                          {customValue.trim() && (
                            <button
                              type="button"
                              className="agent-btn secondary small"
                              onClick={() => {
                                setCustomValue(field.key, '');
                                setValue(field.key, '');
                              }}
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <input
                      type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
                      dir="auto"
                      value={
                        typeof value === 'string' || typeof value === 'number' ? String(value) : ''
                      }
                      placeholder={field.placeholder}
                      onChange={(event) => setValue(field.key, event.target.value)}
                    />
                  )}
                </label>
              </div>
            );
          })}
        </div>
        <div className="agent-form-footer">
          <button className="agent-btn secondary" disabled={busy} onClick={() => void cancel()}>
            Cancel
          </button>
          <button className="agent-btn primary" disabled={busy} onClick={() => void submit()}>
            Submit
          </button>
        </div>
      </div>
    </div>
  );
}
