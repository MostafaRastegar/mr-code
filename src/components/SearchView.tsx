'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useMemo, useRef, useState } from 'react';

import { workspaceStore } from '../stores/workspace';
import { editorPathToUri, editorStore } from '../stores/editor';
import { get } from '../lib/store';
import { resolveLanguageForFile } from '../lib/language-resolver';
import { WindowEventName, dispatchWindowEvent } from '../lib/contracts/events';
import { settingsStore } from '../lib/settings-store';
import { getMonacoInstance } from '../lib/monaco-instance';
import { showAlertPrompt, showConfirmPrompt } from '../stores/windowPrompt';
import { IconFile, IconReplace, IconSearch, IconX } from '@tabler/icons-react';
import { consumeSearchMode, searchModeRequest } from '../lib/activity-store';
import { useStoreValue } from '../lib/hooks';
import './SearchView.css';

interface SearchResult {
  path: string;
  line: number;
  column: number;
  text: string;
  match: string;
}

function buildExcludePattern(manualPattern: string): string | null {
  const configured = Object.entries(get(settingsStore).search.exclude)
    .filter(([, enabled]) => enabled)
    .map(([pattern]) => pattern);
  const trimmed = manualPattern.trim();
  if (trimmed) configured.push(trimmed);
  return configured.length > 0 ? configured.join(',') : null;
}

interface IndexedSearchResult {
  result: SearchResult;
  index: number;
}

function groupResultsByFile(results: SearchResult[]): Map<string, IndexedSearchResult[]> {
  const map = new Map<string, IndexedSearchResult[]>();
  results.forEach((result, index) => {
    if (!map.has(result.path)) {
      map.set(result.path, []);
    }
    map.get(result.path)!.push({ result, index });
  });
  return map;
}

function scalarOffsetToUtf16(text: string, scalarOffset: number): number {
  let utf16Offset = 0;
  let scalarCount = 0;
  for (const char of text) {
    if (scalarCount >= scalarOffset) break;
    utf16Offset += char.length;
    scalarCount += 1;
  }
  return utf16Offset;
}

function splitHighlightedLine(
  text: string,
  column: number,
  match: string
): { before: string; matched: string; after: string } {
  const chars = Array.from(text);
  const start = Math.max(0, Math.min(chars.length, column - 1));
  const matchChars = Array.from(match);
  const end = Math.min(chars.length, start + matchChars.length);
  return {
    before: chars.slice(0, start).join(''),
    matched: chars.slice(start, end).join(''),
    after: chars.slice(end).join(''),
  };
}

async function waitForEditorModel(path: string, timeoutMs = 2000): Promise<boolean> {
  const targetUri = editorPathToUri(path);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const editor = getMonacoInstance();
    const model = editor?.getModel?.();
    if (editor && model && model.uri?.toString?.() === targetUri) {
      return true;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 16));
  }
  return false;
}

export default function SearchView() {
  const [searchQuery, setSearchQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [includePattern, setIncludePattern] = useState('');
  const [excludePattern, setExcludePattern] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(-1);
  const [_selectedFiles, setSelectedFiles] = useState<Set<string>>(() => new Set());

  const searchTimeoutRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const searchResultsRef = useRef<SearchResult[]>([]);
  const activeResultIndexRef = useRef(-1);
  searchResultsRef.current = searchResults;
  activeResultIndexRef.current = activeResultIndex;
  const searchModeRequested = useStoreValue(searchModeRequest);

  useEffect(() => {
    if (!searchModeRequested) return;
    const mode = searchModeRequested;
    setShowReplace(mode === 'replace');
    consumeSearchMode();
    requestAnimationFrame(() => {
      const target = mode === 'replace' ? replaceInputRef.current : searchInputRef.current;
      (target ?? searchInputRef.current)?.focus();
    });
  }, [searchModeRequested]);
  const paramsRef = useRef({
    searchQuery,
    caseSensitive,
    useRegex,
    wholeWord,
    includePattern,
    excludePattern,
  });
  paramsRef.current = {
    searchQuery,
    caseSensitive,
    useRegex,
    wholeWord,
    includePattern,
    excludePattern,
  };

  const groupedResults = useMemo(() => groupResultsByFile(searchResults), [searchResults]);

  async function search() {
    const rootPath = get(workspaceStore).rootPath;
    const {
      searchQuery: query,
      caseSensitive: caseSens,
      useRegex: regex,
      wholeWord: whole,
      includePattern: include,
      excludePattern: exclude,
    } = paramsRef.current;
    if (!rootPath || !query.trim()) {
      setSearchResults([]);
      setActiveResultIndex(-1);
      return;
    }

    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }

    setSearching(true);
    try {
      const results = await invoke<SearchResult[]>('search_in_files', {
        rootPath,
        options: {
          query,
          caseSensitive: caseSens,
          useRegex: regex,
          wholeWord: whole,
          includePattern: include || null,
          excludePattern: buildExcludePattern(exclude),
          maxResults: 500,
        },
      });

      setSearchResults(results);
      setActiveResultIndex(-1);
    } catch (error) {
      console.error('[Search] Error:', error);
      setSearchResults([]);
      setActiveResultIndex(-1);
    } finally {
      setSearching(false);
    }
  }

  function debouncedSearch(query: string) {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }

    if (!query.trim()) {
      setSearchResults([]);
      setActiveResultIndex(-1);
      return;
    }

    searchTimeoutRef.current = window.setTimeout(() => {
      searchTimeoutRef.current = null;
      void search();
    }, 300);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      void search();
    }
  }

  async function openResult(result: SearchResult, index?: number) {
    try {
      if (typeof index === 'number') {
        setActiveResultIndex(index);
        activeResultIndexRef.current = index;
      }
      const fullPath = `${get(workspaceStore).rootPath}/${result.path}`;
      const content = await invoke<string>('read_file', { path: fullPath });
      const language = await invoke<string>('get_file_language', { path: fullPath });

      editorStore.openFile(fullPath, content, resolveLanguageForFile(fullPath, language));

      const ready = await waitForEditorModel(fullPath);
      if (!ready) return;
      const startOffset = scalarOffsetToUtf16(result.text, Math.max(0, result.column - 1));
      const startColumn = startOffset + 1;
      const endColumn = startColumn + result.match.length;
      editorStore.navigateToLine(result.line, startColumn, endColumn);
    } catch (error) {
      console.error('[Search] Failed to open file:', error);
    }
  }

  function navigateResult(result: SearchResult, index: number) {
    void openResult(result, index);
  }

  useEffect(() => {
    const handleFindNavigation = (event: KeyboardEvent) => {
      if (event.key !== 'F4' || event.altKey || event.ctrlKey || event.metaKey) return;
      const results = searchResultsRef.current;
      if (results.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const current = activeResultIndexRef.current;
      const delta = event.shiftKey ? -1 : 1;
      const next =
        current < 0
          ? event.shiftKey
            ? results.length - 1
            : 0
          : (current + delta + results.length) % results.length;
      void openResult(results[next], next);
    };
    window.addEventListener('keydown', handleFindNavigation, true);
    return () => window.removeEventListener('keydown', handleFindNavigation, true);
  }, []);

  function clearSearch() {
    paramsRef.current = { ...paramsRef.current, searchQuery: '' };
    setSearchQuery('');
    setSearchResults([]);
    setActiveResultIndex(-1);
    setSelectedFiles(new Set());
  }

  async function replaceAll() {
    const rootPath = get(workspaceStore).rootPath;
    const {
      searchQuery: query,
      caseSensitive: caseSens,
      useRegex: regex,
      wholeWord: whole,
      includePattern: include,
      excludePattern: exclude,
    } = paramsRef.current;
    if (!rootPath || !query.trim()) return;

    const confirmed = await showConfirmPrompt(
      `Replace all occurrences of "${query}" with "${replaceText}"?`,
      { level: 'warning', confirmLabel: 'Replace All', cancelLabel: 'Cancel' }
    );
    if (!confirmed) return;

    setReplacing(true);
    try {
      const result = await invoke<{ filesModified: number; matchesReplaced: number }>('replace_in_files', {
        rootPath,
        searchQuery: query,
        replaceText,
        options: {
          query,
          caseSensitive: caseSens,
          useRegex: regex,
          wholeWord: whole,
          includePattern: include || null,
          excludePattern: buildExcludePattern(exclude),
          maxResults: 500,
        },
      });

      await showAlertPrompt(
        `Replaced ${result.matchesReplaced} match(es) in ${result.filesModified} file(s)`
      );

      await search();
    } catch (error) {
      console.error('[Replace] Error:', error);
      await showAlertPrompt(`Replace failed: ${error}`, { level: 'error' });
    } finally {
      setReplacing(false);
    }
  }

  function _toggleFileSelection(filePath: string) {
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) {
        next.delete(filePath);
      } else {
        next.add(filePath);
      }
      return next;
    });
  }

  function _toggleAllFiles() {
    setSelectedFiles((prev) => {
      if (prev.size === groupedResults.size) {
        return new Set();
      }
      return new Set([...groupedResults.keys()]);
    });
  }

  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, []);

  const hasQuery = Boolean(searchQuery.trim());

  return (
    <div className="search-view" role="search" aria-label="Search">
      <div className="search-header">
        <h3>SEARCH</h3>
        <button
          className={`toggle-replace-btn${showReplace ? ' active' : ''}`}
          onClick={() => setShowReplace(!showReplace)}
          title="Toggle Replace"
        >
          <IconReplace size={14} />
        </button>
      </div>

      <div className="search-controls">
        <div className="search-input-container">
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              const value = e.target.value;
              paramsRef.current = { ...paramsRef.current, searchQuery: value };
              setSearchQuery(value);
              debouncedSearch(value);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search in files..."
            className="search-input"
          />
          {searchQuery && (
            <button className="clear-btn" onClick={clearSearch}>
              <IconX size={13} />
            </button>
          )}
        </div>

        {showReplace && (
          <div className="replace-input-container">
            <input
              ref={replaceInputRef}
              type="text"
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              placeholder="Replace with..."
              className="search-input"
            />
          </div>
        )}

        <div className="search-options">
          <button
            className={`option-btn${caseSensitive ? ' active' : ''}`}
            onClick={() => setCaseSensitive(!caseSensitive)}
            title="Match Case"
          >
            Aa
          </button>
          <button
            className={`option-btn${wholeWord ? ' active' : ''}`}
            onClick={() => setWholeWord(!wholeWord)}
            title="Match Whole Word"
          >
            |ab|
          </button>
          <button
            className={`option-btn${useRegex ? ' active' : ''}`}
            onClick={() => setUseRegex(!useRegex)}
            title="Use Regular Expression"
          >
            .*
          </button>
        </div>

        <div className="filter-inputs">
          <input
            type="text"
            value={includePattern}
            onChange={(e) => setIncludePattern(e.target.value)}
            placeholder="files to include (e.g. *.ts, src/**)"
            className="filter-input"
          />
          <input
            type="text"
            value={excludePattern}
            onChange={(e) => setExcludePattern(e.target.value)}
            placeholder="files to exclude (e.g. node_modules/**)"
            className="filter-input"
          />
        </div>

        <div className="action-buttons">
          <button
            className="search-btn"
            onClick={search}
            disabled={!hasQuery || searching}
          >
            {searching ? 'Searching...' : 'Search'}
          </button>
          {showReplace && searchResults.length > 0 && (
            <button
              className="replace-btn"
              onClick={replaceAll}
              disabled={replacing || !hasQuery}
            >
              {replacing ? 'Replacing...' : 'Replace All'}
            </button>
          )}
        </div>
      </div>

      <div className="search-results">
        {searching ? (
          <div className="searching-state">
            <p>Searching...</p>
          </div>
        ) : searchResults.length > 0 ? (
          <>
            <div className="results-summary">
              {searchResults.length} result{searchResults.length !== 1 ? 's' : ''} in{' '}
              {groupedResults.size} file{groupedResults.size !== 1 ? 's' : ''}
            </div>
            <div className="results-list">
              {[...groupedResults.entries()].map(([path, results]) => (
                <div key={path} className="file-group">
                  <div className="file-header">
                    <IconFile size={14} />
                    <span className="file-path">{path}</span>
                    <span className="result-count">{results.length}</span>
                  </div>
                  <div className="file-results">
                    {results.map(({ result, index }) => {
                      const highlighted = splitHighlightedLine(
                        result.text,
                        result.column,
                        result.match
                      );
                      return (
                        <button
                          key={`${result.line}:${result.column}:${index}`}
                          className={`result-item${
                            activeResultIndex === index ? ' active' : ''
                          }`}
                          onClick={() => navigateResult(result, index)}
                        >
                          <span className="line-number">
                            {result.line}:{result.column}
                          </span>
                          <span className="result-text">
                            {highlighted.before}
                            <mark className="result-match">{highlighted.matched}</mark>
                            {highlighted.after}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : searchQuery ? (
          <div className="no-results">
            <span className="no-results-icon"><IconSearch size={28} stroke={1.5} /></span>
            <p>No results found</p>
            <p className="hint">Try a different search term</p>
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-icon"><IconSearch size={28} stroke={1.5} /></span>
            <p>Enter search term to find in files</p>
            <p className="hint">Supports regex and glob patterns</p>
          </div>
        )}
      </div>
    </div>
  );
}
