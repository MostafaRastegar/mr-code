'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useMemo, useRef, useState } from 'react';

import { workspaceStore } from '../stores/workspace';
import { editorStore } from '../stores/editor';
import { get } from '../lib/store';
import { resolveLanguageForFile } from '../lib/language-resolver';
import { settingsStore } from '../lib/settings-store';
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

function groupResultsByFile(results: SearchResult[]): Map<string, SearchResult[]> {
  const map = new Map<string, SearchResult[]>();
  for (const result of results) {
    if (!map.has(result.path)) {
      map.set(result.path, []);
    }
    map.get(result.path)!.push(result);
  }
  return map;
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
  const [_selectedFiles, setSelectedFiles] = useState<Set<string>>(() => new Set());

  const searchTimeoutRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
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
    } catch (error) {
      console.error('[Search] Error:', error);
      setSearchResults([]);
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

  async function openResult(result: SearchResult) {
    try {
      const fullPath = `${get(workspaceStore).rootPath}/${result.path}`;
      const content = await invoke<string>('read_file', { path: fullPath });
      const language = await invoke<string>('get_file_language', { path: fullPath });

      editorStore.openFile(fullPath, content, resolveLanguageForFile(fullPath, language));

      setTimeout(() => {
        editorStore.navigateToLine(result.line, result.column);
      }, 100);
    } catch (error) {
      console.error('[Search] Failed to open file:', error);
    }
  }

  function clearSearch() {
    paramsRef.current = { ...paramsRef.current, searchQuery: '' };
    setSearchQuery('');
    setSearchResults([]);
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
                    {results.map((result, index) => (
                      <button
                        key={`${result.line}:${result.column}:${index}`}
                        className="result-item"
                        onClick={() => openResult(result)}
                      >
                        <span className="line-number">
                          {result.line}:{result.column}
                        </span>
                        <span className="result-text">{result.text}</span>
                      </button>
                    ))}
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
