'use client';

import { useCallback, useEffect, useState } from 'react';
import type * as monaco from 'monaco-editor';
import { getLoadedMonaco } from '../lib/monaco-loader';
import { IconAlertCircle, IconAlertTriangle, IconInfoCircle } from '@tabler/icons-react';
import { problemCountsStore } from '../stores/problems';
import './ProblemsPanel.css';

export interface ProblemsPanelProps {
  visible?: boolean;
  editor: monaco.editor.IStandaloneCodeEditor | null;
}

interface Problem {
  severity: monaco.MarkerSeverity;
  message: string;
  resource: string;
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export default function ProblemsPanel({ visible = true, editor }: ProblemsPanelProps) {
  const [problems, setProblems] = useState<Problem[]>([]);
  const [errorCount, setErrorCount] = useState(0);
  const [warningCount, setWarningCount] = useState(0);
  const [infoCount, setInfoCount] = useState(0);

  const updateProblems = useCallback(() => {
    if (!editor) return;
    const monaco = getLoadedMonaco();
    if (!monaco) return;

    const allMarkers = monaco.editor.getModelMarkers({});
    const model = editor.getModel();
    const _currentUri = model ? model.uri.toString() : null;

    const nextProblems = allMarkers.map((marker) => ({
      severity: marker.severity,
      message: marker.message,
      resource: marker.resource.path,
      startLineNumber: marker.startLineNumber,
      startColumn: marker.startColumn,
      endLineNumber: marker.endLineNumber,
      endColumn: marker.endColumn,
    }));

    const nextErrorCount = nextProblems.filter(
      (p) => p.severity === monaco.MarkerSeverity.Error
    ).length;
    const nextWarningCount = nextProblems.filter(
      (p) => p.severity === monaco.MarkerSeverity.Warning
    ).length;
    const nextInfoCount = nextProblems.filter(
      (p) => p.severity === monaco.MarkerSeverity.Info || p.severity === monaco.MarkerSeverity.Hint
    ).length;

    setProblems(nextProblems);
    setErrorCount(nextErrorCount);
    setWarningCount(nextWarningCount);
    setInfoCount(nextInfoCount);

    problemCountsStore.set({
      errors: nextErrorCount,
      warnings: nextWarningCount,
      infos: nextInfoCount,
    });
  }, [editor]);

  function getSeverityIcon(severity: monaco.MarkerSeverity) {
    const markerSeverity = getLoadedMonaco()?.MarkerSeverity;
    if (severity === markerSeverity?.Error) {
      return IconAlertCircle;
    }
    if (severity === markerSeverity?.Warning) {
      return IconAlertTriangle;
    }
    return IconInfoCircle;
  }

  function getSeverityClass(severity: monaco.MarkerSeverity): string {
    const markerSeverity = getLoadedMonaco()?.MarkerSeverity;
    if (severity === markerSeverity?.Error) {
      return 'error';
    }
    if (severity === markerSeverity?.Warning) {
      return 'warning';
    }
    return 'info';
  }

  function handleProblemClick(problem: Problem) {
    if (!editor) return;

    editor.setPosition({
      lineNumber: problem.startLineNumber,
      column: problem.startColumn,
    });
    editor.revealLineInCenter(problem.startLineNumber);
    editor.focus();
  }

  useEffect(() => {
    updateProblems();
  }, [updateProblems]);

  useEffect(() => {
    const monaco = getLoadedMonaco();
    if (!monaco) return;
    const markersListener = monaco.editor.onDidChangeMarkers(() => {
      updateProblems();
    });
    return () => {
      markersListener.dispose();
    };
  }, [updateProblems]);

  if (!visible) {
    return null;
  }

  return (
    <div className="problems-panel" role="alert" aria-live="polite">
      <div className="problems-header">
        <div className="problems-title">
          <span>PROBLEMS</span>
          <div className="problem-counts" aria-live="polite" aria-atomic="true">
            {errorCount > 0 && (
              <span className="count error-count">
                <IconAlertCircle size={14} />
                {errorCount} error{errorCount !== 1 ? 's' : ''}
              </span>
            )}
            {warningCount > 0 && (
              <span className="count warning-count">
                <IconAlertTriangle size={14} />
                {warningCount} warning{warningCount !== 1 ? 's' : ''}
              </span>
            )}
            {infoCount > 0 && (
              <span className="count info-count">
                <IconInfoCircle size={14} />
                {infoCount} info
              </span>
            )}
            {errorCount === 0 && warningCount === 0 && infoCount === 0 && (
              <span className="count">No problems</span>
            )}
          </div>
        </div>
      </div>

      <div className="problems-list" role="list" aria-label="Problems list">
        {problems.length === 0 ? (
          <div className="no-problems">
            <p>No problems detected</p>
          </div>
        ) : (
          problems.map((problem, index) => {
            const Icon = getSeverityIcon(problem.severity);
            return (
              <button
                key={`${problem.resource}:${problem.startLineNumber}:${problem.startColumn}:${index}`}
                className={`problem-item ${getSeverityClass(problem.severity)}`}
                onClick={() => handleProblemClick(problem)}
              >
                <span className="problem-icon">
                  <Icon size={16} />
                </span>
                <div className="problem-details">
                  <div className="problem-message">{problem.message}</div>
                  <div className="problem-location">
                    {problem.resource}:{problem.startLineNumber}:{problem.startColumn}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
