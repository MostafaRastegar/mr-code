'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AVAILABLE_LANGUAGES, type LanguageOption } from '../lib/languages';
import { pushEscapeLayer } from '../lib/escape-stack';
import './QuickPickModal.css';
import './LanguagePicker.css';

export interface LanguagePickerProps {
  currentLanguage: string;
  onSelect: (language: string) => void;
  onClose: () => void;
}

export default function LanguagePicker({
  currentLanguage,
  onSelect,
  onClose,
}: LanguagePickerProps) {
  const [filter, setFilter] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => pushEscapeLayer(() => onCloseRef.current()), []);

  const items = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return AVAILABLE_LANGUAGES;
    return AVAILABLE_LANGUAGES.filter(
      (item) =>
        item.label.toLowerCase().includes(query) || item.id.toLowerCase().includes(query)
    );
  }, [filter]);

  useEffect(() => {
    const index = AVAILABLE_LANGUAGES.findIndex((item) => item.id === currentLanguage);
    setSelectedIndex(index >= 0 ? index : 0);
    queueMicrotask(() => inputRef.current?.focus());
  }, [currentLanguage]);

  useEffect(() => {
    setSelectedIndex((prev) => {
      if (items.length === 0) return 0;
      return prev >= items.length ? items.length - 1 : prev;
    });
  }, [items.length]);

  useEffect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (items.length === 0) return;
        setSelectedIndex((idx) => (idx + 1) % items.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (items.length === 0) return;
        setSelectedIndex((idx) => (idx - 1 + items.length) % items.length);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        const item = items[selectedIndex];
        if (item) {
          onSelect(item.id);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [items, selectedIndex, onSelect, onClose]);

  function choose(item: LanguageOption) {
    onSelect(item.id);
    onClose();
  }

  return (
    <div
      ref={overlayRef}
      className="quickpick-overlay"
      role="presentation"
      tabIndex={-1}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="quickpick-modal language-picker-modal" role="dialog" aria-modal="true" aria-label="Select Language Mode">
        <header>
          <h2>Select Language Mode</h2>
        </header>
        <div className="quickpick-input">
          <input
            ref={inputRef}
            type="text"
            placeholder="Search languages"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setSelectedIndex(0);
            }}
          />
        </div>
        <ul className="quickpick-list" role="listbox" aria-label="Languages">
          {items.length === 0 ? (
            <li className="empty">No matches</li>
          ) : (
            items.map((item, index) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={index === selectedIndex ? 'selected' : undefined}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => choose(item)}
                  role="option"
                  aria-selected={index === selectedIndex}
                >
                  <div className="primary-line">
                    <span className="label">{item.label}</span>
                  </div>
                  <div className="description">{item.id}</div>
                </button>
              </li>
            ))
          )}
        </ul>
        <footer>
          <button className="secondary" onClick={onClose}>
            Cancel
          </button>
        </footer>
      </div>
    </div>
  );
}
