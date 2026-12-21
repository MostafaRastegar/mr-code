'use client';

import { useState } from 'react';
import { useStoreValue } from '../lib/hooks';
import { variables, scopes } from '../lib/stores';
import type { Variable } from '../lib/types';
import {
  IconBolt,
  IconCheck,
  IconChevronRight,
  IconCube,
  IconLetterT,
  IconList,
  IconNumber,
  IconPointFilled,
  IconSearch,
} from '@tabler/icons-react';
import './VariablesPanel.css';


export default function VariablesPanel() {
  const currentScopes = useStoreValue(scopes);
  const currentVariables = useStoreValue(variables);
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

  function toggleExpand(itemId: string) {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }

  function getVariableIcon(variable: Variable) {
    const type = variable.type?.toLowerCase() || '';
    if (type.includes('string')) return IconLetterT;
    if (type.includes('number') || type.includes('int') || type.includes('float')) return IconNumber;
    if (type.includes('bool')) return IconCheck;
    if (type.includes('array') || type.includes('[]')) return IconList;
    if (type.includes('object') || type.includes('{}')) return IconCube;
    if (type.includes('function')) return IconBolt;
    return IconPointFilled;
  }

  function renderVariable(variable: Variable) {
    const VariableIcon = getVariableIcon(variable);
    return (
      <div key={variable.name} className="variable-item">
        <div className="variable-row">
          {variable.variablesReference > 0 ? (
            <button
              className={`expand-icon${expandedItems.has(`var-${variable.name}`) ? ' expanded' : ''}`}
              onClick={() => toggleExpand(`var-${variable.name}`)}
              aria-label="Toggle variable"
            >
              <IconChevronRight size={13} />
            </button>
          ) : (
            <span className="no-expand"></span>
          )}
          <span className="variable-icon">
            <VariableIcon size={13} />
          </span>
          <span className="variable-name">{variable.name}</span>
          <span className="variable-separator">:</span>
          <span className="variable-value">{variable.value}</span>
          {variable.type && <span className="variable-type">{variable.type}</span>}
        </div>
      </div>
    );
  }

  return (
    <div className="variables-panel">
      <div className="header">
        <span className="title">Variables</span>
      </div>

      <div className="content">
        {currentScopes.length === 0 && currentVariables.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">
              <IconSearch size={28} stroke={1.5} />
            </span>
            <p>No variables to display</p>
            <p className="hint">Start debugging to view variables</p>
          </div>
        ) : (
          <>
            {currentScopes.map((scope) => (
              <div key={scope.name} className="scope-section">
                <button
                  className="scope-header"
                  onClick={() => toggleExpand(`scope-${scope.name}`)}
                >
                  <span
                    className={`expand-icon${expandedItems.has(`scope-${scope.name}`) ? ' expanded' : ''}`}
                  >
                    <IconChevronRight size={13} />
                  </span>
                  <span className="scope-name">{scope.name}</span>
                </button>

                {expandedItems.has(`scope-${scope.name}`) && (
                  <div className="scope-content">
                    {currentVariables.map((variable) => renderVariable(variable))}
                  </div>
                )}
              </div>
            ))}

            {currentScopes.length === 0 && (
              <>{currentVariables.map((variable) => renderVariable(variable))}</>
            )}
          </>
        )}
      </div>
    </div>
  );
}
