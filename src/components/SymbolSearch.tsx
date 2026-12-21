'use client';

import { useEffect, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
import { IconFileText, IconHash } from '@tabler/icons-react';
import { useMonacoInstance } from '../lib/hooks';
import { focusTrap } from '../lib/focus-trap';
import './SymbolSearch.css';

export interface SymbolSearchProps {
  visible?: boolean;
  onClose: () => void;
}

interface Symbol {
  name: string;
  kind: monaco.languages.SymbolKind;
  containerName?: string;
  location: {
    uri: string;
    range: monaco.IRange;
  };
}

export default function SymbolSearch({ visible = false, onClose }: SymbolSearchProps) {
  const monacoInstance = useMonacoInstance();
  const [searchQuery, setSearchQuery] = useState('');
  const [symbols, setSymbols] = useState<Symbol[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const overlayEl = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  async function searchSymbols(query: string) {
    if (!query.trim() || !monacoInstance) {
      setSymbols([]);
      return;
    }

    const model = monacoInstance.getModel();
    if (!model) {
      setSymbols([]);
      return;
    }

    try {
      setSymbols([]);
      setSelectedIndex(0);
    } catch (error) {
      console.error('Error searching symbols:', error);
      setSymbols([]);
    }
  }

  function getSymbolKindIcon(kind: monaco.languages.SymbolKind) {
    switch (kind) {
      case monaco.languages.SymbolKind.File:
        return IconFileText;
      case monaco.languages.SymbolKind.Module:
      case monaco.languages.SymbolKind.Namespace:
      case monaco.languages.SymbolKind.Package:
        return IconHash;
      case monaco.languages.SymbolKind.Class:
      case monaco.languages.SymbolKind.Method:
      case monaco.languages.SymbolKind.Property:
      case monaco.languages.SymbolKind.Field:
      case monaco.languages.SymbolKind.Constructor:
      case monaco.languages.SymbolKind.Enum:
      case monaco.languages.SymbolKind.Interface:
      case monaco.languages.SymbolKind.Function:
      case monaco.languages.SymbolKind.Variable:
      case monaco.languages.SymbolKind.Constant:
      case monaco.languages.SymbolKind.String:
      case monaco.languages.SymbolKind.Number:
      case monaco.languages.SymbolKind.Boolean:
      case monaco.languages.SymbolKind.Array:
      default:
        return IconHash;
    }
  }

  function getSymbolKindLabel(kind: monaco.languages.SymbolKind): string {
    return monaco.languages.SymbolKind[kind] || 'Symbol';
  }

  async function selectSymbol(symbol: Symbol) {
    if (!monacoInstance) return;

    monacoInstance.setPosition({
      lineNumber: symbol.location.range.startLineNumber,
      column: symbol.location.range.startColumn,
    });
    monacoInstance.revealLineInCenter(symbol.location.range.startLineNumber);
    monacoInstance.focus();

    onCloseRef.current();
  }

  useEffect(() => {
    if (visible) {
      searchInput.current?.focus();
      setSearchQuery('');
      setSymbols([]);
      setSelectedIndex(0);
    }
  }, [visible]);

  useEffect(() => {
    void searchSymbols(searchQuery);
  }, [searchQuery, monacoInstance]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const el = overlayEl.current;
    if (!el) {
      return;
    }
    const trap = focusTrap(el, { onEscape: () => onCloseRef.current() });
    return () => trap.destroy();
  }, [visible]);

  useEffect(() => {
    function handleKeydown(e: KeyboardEvent) {
      if (!visible) return;

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((prev) => Math.min(prev + 1, symbols.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((prev) => Math.max(prev - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (symbols[selectedIndex]) {
            void selectSymbol(symbols[selectedIndex]);
          }
          break;
      }
    }

    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [visible, symbols, selectedIndex, monacoInstance]);

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onCloseRef.current();
    }
  }

  if (!visible) {
    return null;
  }

  return (
    <div
      ref={overlayEl}
      className="symbol-search-overlay"
      onClick={handleOverlayClick}
      role="presentation"
      tabIndex={-1}
    >
      <div
        className="symbol-search-container"
        role="dialog"
        aria-modal="true"
        aria-label="Symbol search"
      >
        <input
          ref={searchInput}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          type="text"
          className="symbol-search-input"
          placeholder="Search symbols in current file... (Ctrl+T)"
          autoComplete="off"
          spellCheck={false}
          aria-label="Search symbols in current file"
          aria-controls="symbol-search-results"
        />

        <div className="symbol-results" id="symbol-search-results" role="listbox" aria-label="Symbols">
          {symbols.length === 0 && searchQuery.trim() ? (
            <div className="no-results">No symbols found</div>
          ) : symbols.length === 0 ? (
            <div className="no-results">
              Type to search for symbols (functions, classes, variables...)
            </div>
          ) : (
            symbols.map((symbol, index) => {
              const Icon = getSymbolKindIcon(symbol.kind);
              return (
                <button
                  key={`${symbol.name}-${index}`}
                  className={`symbol-result-item${index === selectedIndex ? ' selected' : ''}`}
                  onClick={() => selectSymbol(symbol)}
                  onMouseEnter={() => setSelectedIndex(index)}
                  role="option"
                  aria-selected={index === selectedIndex}
                >
                  <div className="symbol-icon">
                    <Icon size={16} />
                  </div>
                  <div className="symbol-info">
                    <div className="symbol-name">{symbol.name}</div>
                    {symbol.containerName && (
                      <div className="symbol-container">{symbol.containerName}</div>
                    )}
                  </div>
                  <div className="symbol-kind">{getSymbolKindLabel(symbol.kind)}</div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
