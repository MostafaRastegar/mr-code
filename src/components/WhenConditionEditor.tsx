'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { IconChevronDown, IconSearch, IconX } from '@tabler/icons-react';
import { pushEscapeLayer } from '../lib/escape-stack';
import {
  appendWhenCondition,
  filterWhenConditions,
  type WhenConditionInfo,
} from '../lib/when-conditions';
import './WhenConditionEditor.css';

export interface WhenConditionEditorProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  autoFocus?: boolean;
}

export default function WhenConditionEditor({
  value,
  onChange,
  label = 'When condition',
  autoFocus = false,
}: WhenConditionEditorProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const options = useMemo(() => filterWhenConditions(searchQuery), [searchQuery]);

  useEffect(() => {
    if (autoFocus) searchRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery]);

  useEffect(() => {
    if (!open) return;
    return pushEscapeLayer(() => setOpen(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [open]);

  function selectCondition(condition: WhenConditionInfo) {
    onChange(appendWhenCondition(value, condition));
    setSearchQuery('');
    setOpen(false);
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setHighlightedIndex((index) => Math.min(index + 1, Math.max(options.length - 1, 0)));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setHighlightedIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (open && options[highlightedIndex]) {
        selectCondition(options[highlightedIndex]);
      }
      return;
    }
    if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div className="ks-when-editor" ref={rootRef}>
      <div className="ks-when-select">
        <div
          className={`ks-when-select-control${open ? ' open' : ''}`}
          onClick={() => {
            setOpen(true);
            searchRef.current?.focus();
          }}
        >
          <IconSearch size={14} />
          <input
            ref={searchRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls="ks-when-condition-options"
            aria-autocomplete="list"
            aria-label="Search system conditions"
            placeholder="Search system conditions..."
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={handleSearchKeyDown}
            spellCheck={false}
          />
          {searchQuery ? (
            <button
              type="button"
              className="ks-when-select-icon"
              aria-label="Clear condition search"
              onClick={(event) => {
                event.stopPropagation();
                setSearchQuery('');
                searchRef.current?.focus();
              }}
            >
              <IconX size={13} />
            </button>
          ) : (
            <button
              type="button"
              className="ks-when-select-icon"
              aria-label="Toggle system conditions"
              aria-expanded={open}
              onClick={(event) => {
                event.stopPropagation();
                setOpen((previous) => !previous);
                searchRef.current?.focus();
              }}
            >
              <IconChevronDown size={14} className={open ? 'rotated' : ''} />
            </button>
          )}
        </div>

        {open && (
          <div className="ks-when-options" id="ks-when-condition-options" role="listbox">
            {options.length === 0 ? (
              <div className="ks-when-options-empty">No system conditions match your search.</div>
            ) : (
              options.map((condition, index) => (
                <button
                  key={condition.key}
                  type="button"
                  role="option"
                  aria-selected={index === highlightedIndex}
                  className={`ks-when-option${index === highlightedIndex ? ' highlighted' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onClick={() => selectCondition(condition)}
                >
                  <div className="ks-when-option-main">
                    <span className="ks-when-option-key">{condition.key}</span>
                    <span className="ks-when-option-category">{condition.category}</span>
                  </div>
                  <div className="ks-when-option-description">{condition.description}</div>
                  {condition.examples && condition.examples.length > 0 && (
                    <div className="ks-when-option-examples">
                      Examples: {condition.examples.slice(0, 5).join(', ')}
                    </div>
                  )}
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="ks-when-expression">
        <div className="ks-when-expression-header">
          <span>{label}</span>
          {value && (
            <button
              type="button"
              className="ks-when-clear"
              onClick={() => onChange('')}
              title="Clear when expression"
            >
              Clear
            </button>
          )}
        </div>
        <input
          type="text"
          className="ks-when-expression-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setOpen(false)}
          placeholder="Leave empty to always enable, or select a condition above"
          aria-label={label}
          spellCheck={false}
        />
        <p className="ks-when-expression-hint">
          Conditions are joined with <code>&amp;&amp;</code>; you can refine the expression directly.
        </p>
      </div>
    </div>
  );
}
